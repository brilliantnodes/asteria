//! Who may do what: the five roles, replacing a lost key, and screening wallets.
use soroban_sdk::{
    contractclient,
    token::{StellarAssetClient, TokenClient},
    Address, BytesN, Env, Map, String, Symbol, Vec,
};

use crate::errors::Error;
use crate::store::{self, Key};
use crate::types::*;

/// The contract that checks proofs about sealed names.
#[allow(dead_code)]
#[contractclient(name = "NameCheckClient")]
pub trait NameCheck {
    fn check(
        e: Env,
        seal: BytesN<32>,
        root: BytesN<32>,
        wallet: Address,
        proof: BytesN<384>,
    ) -> bool;
}

/// Checks the caller's signature, then that the caller holds this role.
///
/// The caller names itself, so the wrong role holder gets a numbered refusal that can be
/// read on chain instead of a bare "not authorised".
pub fn only(e: &Env, caller: &Address, role: Role) -> Result<(), Error> {
    caller.require_auth();
    holds(e, caller, role)
}

/// The same for a caller whose signature was checked already.
fn holds(e: &Env, caller: &Address, role: Role) -> Result<(), Error> {
    if holder(&store::roles(e), role) == *caller {
        return Ok(());
    }
    Err(match role {
        Role::Manager => Error::NotManager,
        Role::Administrator => Error::NotAdministrator,
        Role::Reviewer => Error::NotReviewer,
        Role::Officer => Error::NotOfficer,
        Role::Agent => Error::NotAgent,
    })
}

pub fn holder(roles: &Roles, role: Role) -> Address {
    match role {
        Role::Manager => &roles.manager,
        Role::Administrator => &roles.administrator,
        Role::Reviewer => &roles.reviewer,
        Role::Officer => &roles.officer,
        Role::Agent => &roles.agent,
    }
    .clone()
}

pub const ALL: [Role; 5] = [
    Role::Manager,
    Role::Administrator,
    Role::Reviewer,
    Role::Officer,
    Role::Agent,
];

pub fn role_of(roles: &Roles, who: &Address) -> Option<Role> {
    ALL.into_iter().find(|role| holder(roles, *role) == *who)
}

/// True when every role has its own address.
pub fn are_distinct(roles: &Roles) -> bool {
    ALL.into_iter()
        .all(|role| role_of(roles, &holder(roles, role)) == Some(role))
}

/// Whether the terms let the fund pay this address.
pub fn is_paid(terms: &Terms, who: &Address) -> bool {
    terms.fee_payee == *who || terms.payees.contains(who)
}

/// Records a step that anyone may take. Role holders sign with their own name. For anybody
/// else the step stands under the fund's, where readers of the history will find it.
pub fn note_from_anyone(
    e: &Env,
    book: &mut Book,
    caller: &Address,
    what: &str,
    subject: u32,
    wallet: Option<&Address>,
) {
    let known = role_of(&store::roles(e), caller).is_some();
    let fund = e.current_contract_address();
    let who = if known { caller } else { &fund };
    store::record(e, book, who, what, subject, wallet, None);
}

/// Longest name, memo or reason the fund keeps, in bytes.
const MAX_TEXT: u32 = 200;
/// Most sanctions lists one screening may name.
const MAX_LISTS: u32 = 20;

pub fn check_text(text: &String) -> Result<(), Error> {
    (text.len() <= MAX_TEXT).then_some(()).ok_or(Error::BadText)
}

/// A reason has to say something.
pub fn check_reason(reason: &String) -> Result<(), Error> {
    if reason.is_empty() {
        return Err(Error::BadText);
    }
    check_text(reason)
}

// ---- Screening ----

/// The investor asks. The same signature opens their wallet to the share asset, which
/// stays locked until the officer approves.
///
/// The ledger gets only a seal of the name. The investor tells the name and its secret number
/// to the agent and the officer in private, and they check that it gives the same seal.
pub fn ask_screening(e: &Env, investor: &Address, name: BytesN<32>) -> Result<u32, Error> {
    investor.require_auth();
    let terms = store::terms(e);
    let insider = role_of(&store::roles(e), investor).is_some()
        || *investor == terms.desk
        || *investor == e.current_contract_address();
    if insider {
        return Err(Error::RoleHolderCannotInvest);
    }

    let mut file = store::wallet(e, investor).unwrap_or(WalletFile {
        name: None,
        standing: Standing::Unknown,
        request: 0,
        asked_name: name.clone(),
        asked_at: 0,
        screened_at: 0,
        evidence: None,
        lists: Vec::new(e),
        cleared: Vec::new(e),
        decided_at: 0,
        valid_until: 0,
        orders: 0,
    });
    if file.standing == Standing::Frozen {
        return Err(Error::WalletFrozen);
    }
    shares(e).trust(investor);
    file.request += 1;
    file.asked_name = name;
    file.asked_at = e.ledger().timestamp();
    // What the agent filed before was about an earlier request, perhaps under another name.
    file.screened_at = 0;
    file.evidence = None;
    file.lists = Vec::new(e);
    file.cleared = Vec::new(e);
    store::save(e, &Key::Wallet(investor.clone()), &file);
    let request = file.request;
    note(
        e,
        investor,
        "screening_asked",
        request,
        Some(investor),
        None,
    );
    Ok(request)
}

/// The agent publishes the fingerprint of an official list it is about to use.
pub fn post_list(
    e: &Env,
    caller: &Address,
    name: Symbol,
    entries: u32,
    fingerprint: BytesN<32>,
    root: BytesN<32>,
) -> Result<u32, Error> {
    only(e, caller, Role::Agent)?;
    let mut book = store::book(e);
    book.lists += 1;
    let list = SanctionsList {
        name: name.clone(),
        entries,
        fingerprint,
        root,
        posted_at: e.ledger().timestamp(),
    };
    store::save(e, &Key::List(book.lists), &list);
    store::save(e, &Key::LatestList(name), &book.lists);
    let number = book.lists;
    store::record(e, &mut book, caller, "list_posted", number, None, None);
    Ok(number)
}

/// The agent records that it screened a wallet that asked. This is all it can do.
pub fn recommend(
    e: &Env,
    caller: &Address,
    wallet: &Address,
    request: u32,
    evidence: BytesN<32>,
    lists: Vec<u32>,
) -> Result<(), Error> {
    only(e, caller, Role::Agent)?;
    let mut known = pending(e, wallet, request)?;
    let posted = 1..=store::book(e).lists;
    if lists.len() > MAX_LISTS || lists.iter().any(|number| !posted.contains(&number)) {
        return Err(Error::ListsNotCurrent);
    }
    check_lists(e, &lists)?;
    known.screened_at = e.ledger().timestamp();
    known.evidence = Some(evidence);
    known.lists = lists;
    store::save(e, &Key::Wallet(wallet.clone()), &known);
    note(e, caller, "screened", request, Some(wallet), None);
    Ok(())
}

/// Records proofs that the name in the latest request is not on the lists. Nobody has to
/// sign: only someone who knows the name and its secret number can make such a proof. An
/// investor can add a proof whenever a new list comes out, without being asked.
pub fn prove_name(e: &Env, wallet: &Address, proofs: Map<u32, BytesN<384>>) -> Result<(), Error> {
    let checker = store::terms(e).name_check.ok_or(Error::NameNotProved)?;
    let mut file = store::wallet(e, wallet).ok_or(Error::NothingAsked)?;
    if proofs.is_empty() || proofs.len() > MAX_LISTS {
        return Err(Error::ProofDoesNotHold);
    }
    let is_latest = |number: u32, list: &SanctionsList| {
        store::load(e, &Key::LatestList(list.name.clone())) == Some(number)
    };
    // Proofs about lists that were replaced are of no more use.
    let still_counts = |number: &u32| {
        store::load(e, &Key::List(*number)).is_some_and(|list| is_latest(*number, &list))
    };
    let mut cleared = Vec::from_iter(e, file.cleared.iter().filter(still_counts));
    let mut news = false;
    for (number, proof) in proofs.iter() {
        let list: SanctionsList =
            store::load(e, &Key::List(number)).ok_or(Error::ListsNotCurrent)?;
        if !is_latest(number, &list) || cleared.len() == MAX_LISTS {
            return Err(Error::ListsNotCurrent);
        }
        let answer = NameCheckClient::new(e, &checker).try_check(
            &file.asked_name,
            &list.root,
            wallet,
            &proof,
        );
        if answer != Ok(Ok(true)) {
            return Err(Error::ProofDoesNotHold);
        }
        if !cleared.contains(number) {
            cleared.push_back(number);
            news = true;
        }
    }
    // Anyone can send an old proof again. It must not fill the investor's history.
    if !news {
        return Ok(());
    }
    file.cleared = cleared;
    store::save(e, &Key::Wallet(wallet.clone()), &file);
    note(e, wallet, "name_proved", file.request, Some(wallet), None);
    Ok(())
}

/// A screening counts only if it used the latest version of every list the terms require.
fn check_lists(e: &Env, used: &Vec<u32>) -> Result<(), Error> {
    for name in store::terms(e).required_lists.iter() {
        let latest: Option<u32> = store::load(e, &Key::LatestList(name));
        if !latest.is_some_and(|number| used.contains(number)) {
            return Err(Error::ListsNotCurrent);
        }
    }
    Ok(())
}

/// The officer decides on a wallet that the agent has screened, and names the agent's report
/// by its fingerprint. A report that was swapped just before the signature arrived is not
/// approved by mistake. If a newer list came out in the meantime, the wallet has to be
/// screened again first.
///
/// Where the terms name a contract that checks proofs, an approval also needs a proof for
/// every list. What is left to trust is that the agent posts the real lists, and anyone can
/// check that: the root and the fingerprint follow from the official list.
pub fn decide(
    e: &Env,
    caller: &Address,
    wallet: &Address,
    request: u32,
    evidence: BytesN<32>,
    approve: bool,
    valid_until: u64,
) -> Result<(), Error> {
    only(e, caller, Role::Officer)?;
    let file = pending(e, wallet, request)?;
    let Some(filed) = &file.evidence else {
        return Err(Error::NotScreened);
    };
    if *filed != evidence {
        return Err(Error::RequestChanged);
    }
    check_lists(e, &file.lists)?;
    if approve && store::terms(e).name_check.is_some() {
        check_lists(e, &file.cleared).map_err(|_| Error::NameNotProved)?;
    }
    settle_request(e, caller, wallet, file, approve, valid_until, None)
}

/// The officer decides without the agent, and has to say why in public. This is also the way
/// for an honest investor who happens to have the same name as somebody on a list.
pub fn decide_unscreened(
    e: &Env,
    caller: &Address,
    wallet: &Address,
    request: u32,
    approve: bool,
    valid_until: u64,
    reason: String,
) -> Result<(), Error> {
    only(e, caller, Role::Officer)?;
    let file = pending(e, wallet, request)?;
    check_reason(&reason)?;
    settle_request(e, caller, wallet, file, approve, valid_until, Some(reason))
}

/// Refusing a wallet that already holds shares works like a freeze, until it asks again and
/// is approved. An officer who only wants it to leave lets the old approval run out.
fn settle_request(
    e: &Env,
    caller: &Address,
    wallet: &Address,
    mut file: WalletFile,
    approve: bool,
    valid_until: u64,
    reason: Option<String>,
) -> Result<(), Error> {
    let now = e.ledger().timestamp();
    if approve && (valid_until <= now || valid_until - now > store::terms(e).max_approval) {
        return Err(Error::BadExpiry);
    }
    file.standing = if approve {
        file.name = Some(file.asked_name.clone());
        Standing::Approved
    } else {
        Standing::Refused
    };
    file.valid_until = if approve { valid_until } else { 0 };
    file.decided_at = now;
    file.asked_at = 0;
    store::save(e, &Key::Wallet(wallet.clone()), &file);
    if approve {
        shares(e).set_authorized(wallet, &true);
    } else {
        lock(e, wallet);
    }
    let what = if approve {
        "wallet_approved"
    } else {
        "wallet_refused"
    };
    note(e, caller, what, file.request, Some(wallet), reason);
    Ok(())
}

/// Ends an approval: the officer at any time, for instance because a new list came out, and
/// anyone once it has run out.
///
/// From then on the wallet cannot receive shares, even from another investor. It can still
/// hand in what it has, and it can ask to be screened again.
pub fn end_approval(e: &Env, caller: &Address, wallet: &Address) -> Result<(), Error> {
    caller.require_auth();
    let mut file = approved(e, wallet)?;
    if !has_ended(e, &file) {
        holds(e, caller, Role::Officer)?;
        file.valid_until = e.ledger().timestamp();
        store::save(e, &Key::Wallet(wallet.clone()), &file);
    } else if !shares(e).authorized(wallet) {
        return Err(Error::ApprovalExpired); // and already locked
    }
    lock(e, wallet);
    let mut book = store::book(e);
    note_from_anyone(e, &mut book, caller, "approval_ended", 0, Some(wallet));
    Ok(())
}

/// Whether an approval has run out or was ended.
pub fn has_ended(e: &Env, file: &WalletFile) -> bool {
    file.valid_until <= e.ledger().timestamp()
}

/// Takes shares that an investor hands in.
pub fn take_shares(e: &Env, investor: &Address, amount: i128) {
    move_shares(e, investor, investor, &e.current_contract_address(), amount);
}

/// Sends an investor shares that are already theirs: bought while they were approved, or
/// handed in and taken back.
pub fn give_shares(e: &Env, investor: &Address, amount: i128) {
    move_shares(e, investor, &e.current_contract_address(), investor, amount);
}

/// Moves shares between the fund and an investor. A wallet whose approval has ended is
/// unlocked for this one transfer and locked again in the same call.
fn move_shares(e: &Env, investor: &Address, from: &Address, to: &Address, amount: i128) {
    let token = store::terms(e).share;
    let ended = store::wallet(e, investor).is_some_and(|file| has_ended(e, &file));
    if ended {
        shares(e).set_authorized(investor, &true);
    }
    TokenClient::new(e, &token).transfer(from, to, &amount);
    if ended {
        shares(e).set_authorized(investor, &false);
    }
}

pub fn freeze(e: &Env, caller: &Address, wallet: &Address, reason: String) -> Result<(), Error> {
    only(e, caller, Role::Officer)?;
    check_reason(&reason)?;
    let mut file = store::wallet(e, wallet).ok_or(Error::WalletNotApproved)?;
    if file.standing != Standing::Approved {
        return Err(Error::WalletNotApproved);
    }
    file.standing = Standing::Frozen;
    store::save(e, &Key::Wallet(wallet.clone()), &file);
    lock(e, wallet);
    note(e, caller, "wallet_frozen", 0, Some(wallet), Some(reason));
    Ok(())
}

pub fn unfreeze(e: &Env, caller: &Address, wallet: &Address) -> Result<(), Error> {
    only(e, caller, Role::Officer)?;
    let mut file = store::wallet(e, wallet).ok_or(Error::WalletNotApproved)?;
    if file.standing != Standing::Frozen {
        return Err(Error::WalletNotApproved);
    }
    file.standing = Standing::Approved;
    store::save(e, &Key::Wallet(wallet.clone()), &file);
    if !has_ended(e, &file) {
        shares(e).set_authorized(wallet, &true);
    }
    note(e, caller, "wallet_unfrozen", 0, Some(wallet), None);
    Ok(())
}

/// Takes away a wallet's right to hold shares.
///
/// A wallet that closed its trustline cannot be locked, and holds nothing. If it opens a
/// new one, Stellar starts that one locked. So only a wallet that is still unlocked
/// afterwards is an error.
fn lock(e: &Env, wallet: &Address) {
    let share = shares(e);
    if share.try_set_authorized(wallet, &false).is_err() {
        let open = share.try_authorized(wallet);
        assert!(!matches!(open, Ok(Ok(true))), "wallet is still unlocked");
    }
}

/// The wallet's file, if this request is the latest and nobody has decided on it yet.
fn pending(e: &Env, wallet: &Address, request: u32) -> Result<WalletFile, Error> {
    let file = store::wallet(e, wallet)
        .filter(|file| file.asked_at > 0 && file.standing != Standing::Frozen)
        .ok_or(Error::NothingAsked)?;
    if file.request != request {
        return Err(Error::RequestChanged);
    }
    Ok(file)
}

/// The wallet's file, if the officer approved it and has not frozen it since.
pub fn approved(e: &Env, wallet: &Address) -> Result<WalletFile, Error> {
    let file = store::wallet(e, wallet).ok_or(Error::WalletNotApproved)?;
    match file.standing {
        Standing::Approved => Ok(file),
        Standing::Frozen => Err(Error::WalletFrozen),
        _ => Err(Error::WalletNotApproved),
    }
}

fn shares(e: &Env) -> StellarAssetClient<'static> {
    StellarAssetClient::new(e, &store::terms(e).share)
}

fn note(
    e: &Env,
    who: &Address,
    what: &str,
    number: u32,
    wallet: Option<&Address>,
    text: Option<String>,
) {
    store::record(e, &mut store::book(e), who, what, number, wallet, text);
}

// ---- Replacing a key ----

/// A role holder proposes a new key for another role. The agent has no say in this.
pub fn propose_key(e: &Env, caller: &Address, role: Role, new_key: Address) -> Result<(), Error> {
    may_replace(e, caller, role)?;
    if key_change(e).is_ok_and(|change| !has_lapsed(e, &change)) {
        return Err(Error::KeyChangeWaiting);
    }
    if !is_unused(e, &new_key) {
        return Err(Error::KeyInUse);
    }
    let change = KeyChange {
        role,
        new_key: new_key.clone(),
        proposed_by: caller.clone(),
        effective_at: 0,
    };
    store::put(e, &Key::Handover, &change);
    note(e, caller, "key_proposed", role as u32, Some(&new_key), None);
    Ok(())
}

/// A second role holder agrees to exactly this change, and the notice period starts.
pub fn approve_key(e: &Env, caller: &Address, role: Role, new_key: Address) -> Result<(), Error> {
    let mut change = key_change(e)?;
    may_replace(e, caller, change.role)?;
    if change.role != role || change.new_key != new_key {
        return Err(Error::KeyChangeDiffers);
    }
    if change.proposed_by == *caller || change.effective_at > 0 {
        return Err(Error::KeyChangeWaiting);
    }
    change.effective_at = e.ledger().timestamp() + store::terms(e).key_notice;
    store::put(e, &Key::Handover, &change);
    note(e, caller, "key_approved", change.role as u32, None, None);
    Ok(())
}

/// The present holder of the role can stop the change until it takes effect, so two
/// others cannot quietly push out someone who still has their key. Before a second person
/// has agreed, any role holder can clear the change away.
pub fn object_key(e: &Env, caller: &Address) -> Result<(), Error> {
    let change = key_change(e)?;
    let present = holder(&store::roles(e), change.role);
    if *caller == present || *caller == change.proposed_by {
        caller.require_auth();
    } else if change.effective_at == 0 {
        may_replace(e, caller, change.role)?;
    } else {
        return Err(Error::NotARoleHolder);
    }
    e.storage().instance().remove(&Key::Handover);
    note(e, caller, "key_stopped", change.role as u32, None, None);
    Ok(())
}

/// The new key takes the role. It signs this itself, which proves that it works. It names the
/// role, so that an agent's key can be limited to the agent's seat.
pub fn complete_key(e: &Env, role: Role) -> Result<(), Error> {
    let change = key_change(e)?;
    change.new_key.require_auth();
    if change.role != role {
        return Err(Error::KeyChangeDiffers);
    }
    if change.effective_at == 0 || e.ledger().timestamp() < change.effective_at {
        return Err(Error::NoticeNotOver);
    }
    if has_lapsed(e, &change) {
        return Err(Error::NoKeyChange);
    }
    // The address may have asked to invest, or taken another role, during the notice.
    if !is_unused(e, &change.new_key) {
        return Err(Error::KeyInUse);
    }
    let mut roles = store::roles(e);
    let before = holder(&roles, role);
    let seat = match role {
        Role::Manager => &mut roles.manager,
        Role::Administrator => &mut roles.administrator,
        Role::Reviewer => &mut roles.reviewer,
        Role::Officer => &mut roles.officer,
        Role::Agent => &mut roles.agent,
    };
    *seat = change.new_key.clone();
    store::put(e, &Key::Roles, &roles);
    e.storage().instance().remove(&Key::Handover);
    store::remember(e, &before);
    // Naming the earlier key lets a reader find every step it took.
    note(
        e,
        &change.new_key,
        "key_replaced",
        role as u32,
        Some(&before),
        None,
    );
    Ok(())
}

fn key_change(e: &Env) -> Result<KeyChange, Error> {
    let waiting = e.storage().instance().get(&Key::Handover);
    waiting.ok_or(Error::NoKeyChange)
}

/// A new key that does not sign within one more notice period loses its turn, so an
/// abandoned change cannot block the next one.
fn has_lapsed(e: &Env, change: &KeyChange) -> bool {
    let last_call = change.effective_at + store::terms(e).key_notice;
    change.effective_at > 0 && e.ledger().timestamp() > last_call
}

/// A role holder may act on any role but their own. The agent may not act at all.
fn may_replace(e: &Env, caller: &Address, role: Role) -> Result<(), Error> {
    caller.require_auth();
    match role_of(&store::roles(e), caller) {
        Some(own) if own != role && own != Role::Agent => Ok(()),
        _ => Err(Error::NotARoleHolder),
    }
}

fn is_unused(e: &Env, key: &Address) -> bool {
    let terms = store::terms(e);
    role_of(&store::roles(e), key).is_none()
        && store::wallet(e, key).is_none()
        && !store::is_known(e, key)
        && !is_paid(&terms, key)
        && *key != terms.desk
        && *key != e.current_contract_address()
}
