//! An investor's account that opens with a fingerprint or a face.
//!
//! The key is a passkey. It is made inside the investor's phone or computer and never leaves
//! it, or leaves it only locked, when the maker of the device keeps a copy. There is no
//! secret phrase to write down or to lose, and no wallet to install.
//!
//! The device signs only after it has recognised its owner, and this account insists on it.
//! Reading the signature is left to OpenZeppelin's library.
#![no_std]
use soroban_sdk::{
    auth::{Context, CustomAccountInterface},
    contract, contracterror, contractevent, contractimpl, contracttype,
    crypto::Hash,
    vec,
    xdr::ToXdr,
    BytesN, Env, Vec,
};
use stellar_accounts::verifiers::webauthn::{verify, WebAuthnSigData};

const DAY: u32 = 17_280; // ledgers, at five seconds each
const KEEP_FOR: u32 = 120 * DAY;
const RENEW_BELOW: u32 = 100 * DAY;
/// Most devices one account can have.
const MOST_KEYS: u32 = 5;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    /// This passkey does not belong to the account.
    UnknownKey = 1,
    /// The account has this passkey already.
    KnownKey = 2,
    /// An account keeps at least one passkey and at most five.
    WrongNumberOfKeys = 3,
}

#[contracttype]
enum Key {
    Passkeys,
    /// How many times the passkeys have changed.
    Changes,
}

/// What a device hands over, and which of the passkeys made it.
#[contracttype]
#[derive(Clone, Debug)]
pub struct Approval {
    pub key: BytesN<65>,
    pub signed: WebAuthnSigData,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct KeysChanged {
    pub count: u32,
}

#[contract]
pub struct PasskeyAccount;

#[contractimpl]
impl PasskeyAccount {
    /// Keys are public keys of the curve secp256r1, uncompressed.
    pub fn __constructor(e: Env, key: BytesN<65>) {
        save(&e, &vec![&e, key]);
    }

    pub fn passkeys(e: Env) -> Vec<BytesN<65>> {
        e.storage().instance().get(&Key::Passkeys).unwrap()
    }

    /// What a new device has to sign to join this account. It is another one after every
    /// change, so the old answer of a device that was lost does not let it join again.
    pub fn invitation(e: Env) -> BytesN<32> {
        let joining = (e.current_contract_address(), changes(&e));
        e.crypto().sha256(&joining.to_xdr(&e)).to_bytes()
    }

    /// Adds the passkey of another device, so that losing one does not lose the account.
    ///
    /// The new device signs the invitation. Without that, a mistyped key that no device can
    /// sign for would count as a passkey, and the last working one could then be removed.
    pub fn add_passkey(e: Env, joining: Approval) -> Result<(), Error> {
        e.current_contract_address().require_auth();
        let Approval { key, signed } = joining;
        let invitation = Self::invitation(e.clone());
        verify(&e, &invitation.into(), &key, &signed);
        let mut keys = Self::passkeys(e.clone());
        if keys.contains(&key) {
            return Err(Error::KnownKey);
        }
        if keys.len() == MOST_KEYS {
            return Err(Error::WrongNumberOfKeys);
        }
        keys.push_back(key);
        save(&e, &keys);
        Ok(())
    }

    /// Removes the passkey of a device that was lost or sold.
    pub fn remove_passkey(e: Env, key: BytesN<65>) -> Result<(), Error> {
        e.current_contract_address().require_auth();
        let mut keys = Self::passkeys(e.clone());
        let place = keys.first_index_of(&key).ok_or(Error::UnknownKey)?;
        if keys.len() == 1 {
            return Err(Error::WrongNumberOfKeys);
        }
        keys.remove(place);
        save(&e, &keys);
        Ok(())
    }
}

fn changes(e: &Env) -> u32 {
    e.storage().instance().get(&Key::Changes).unwrap_or(0)
}

fn save(e: &Env, keys: &Vec<BytesN<65>>) {
    let own = e.storage().instance();
    own.set(&Key::Passkeys, keys);
    own.set(&Key::Changes, &(changes(e) + 1));
    KeysChanged { count: keys.len() }.publish(e);
}

#[contractimpl]
impl CustomAccountInterface for PasskeyAccount {
    type Error = Error;
    type Signature = Approval;

    /// Stellar calls this whenever the account's approval is needed. `payload` stands for
    /// exactly the calls the investor approves, and the device has signed it.
    fn __check_auth(
        e: Env,
        payload: Hash<32>,
        approval: Approval,
        _calls: Vec<Context>,
    ) -> Result<(), Error> {
        if !Self::passkeys(e.clone()).contains(&approval.key) {
            return Err(Error::UnknownKey);
        }
        e.storage().instance().extend_ttl(RENEW_BELOW, KEEP_FOR);
        // Fails by itself unless the signature is right and the owner was recognised.
        verify(&e, &payload.into(), &approval.key, &approval.signed);
        Ok(())
    }
}

#[cfg(test)]
mod test;
