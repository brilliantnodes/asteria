//! Tests of the fund, run against Stellar's real asset contract.
//!
//! [`World`] is a small fund with its own dollar, two test assets, a price feed and a
//! desk. Every rule and every refusal has a test. `random.rs` fires random calls and
//! checks the promises that must hold after each one.
extern crate std;

mod dealing;
mod keys;
mod leaving;
mod nav;
mod opening;
mod payments;
mod quote;
mod random;
mod screening;

use soroban_sdk::{
    symbol_short,
    testutils::{Address as _, EnvTestConfig, IssuerFlags, Ledger, Register, StellarAssetContract},
    token::{StellarAssetClient, TokenClient},
    vec, Address, BytesN, Env, Map, String, Symbol, Vec,
};
use test_desk::TestDesk;
use test_feed::{TestFeed, TestFeedClient};

use crate::math::UNIT;
use crate::{AssetTerms, Fund, FundClient, Roles, Terms};

/// One dollar in the price feed, which has fourteen decimals.
pub const PRICE: i128 = 100_000_000_000_000;
pub const GOLD: i128 = 3_500 * PRICE;
pub const EURO: i128 = 108 * PRICE / 100;
pub const DAY: u64 = 86_400;
/// How long the tests usually leave a period open, and when it would end by itself.
pub const MONTH: u64 = 30 * DAY;
pub const PERIOD: u64 = 31 * DAY;

pub struct World {
    pub e: Env,
    pub fund: FundClient<'static>,
    pub terms: Terms,
    pub roles: Roles,
    pub feed: TestFeedClient<'static>,
    pub dollar: TokenClient<'static>,
    pub share: TokenClient<'static>,
    pub gold: TokenClient<'static>,
    pub euro: TokenClient<'static>,
    pub payee: Address,
}

pub fn text(e: &Env, s: &str) -> String {
    String::from_str(e, s)
}

/// An asset that wallets may hold only once its administrator lets them.
pub fn restricted_asset(e: &Env) -> StellarAssetContract {
    let asset = e.register_stellar_asset_contract_v2(Address::generate(e));
    asset.issuer().set_flag(IssuerFlags::RequiredFlag);
    asset.issuer().set_flag(IssuerFlags::RevocableFlag);
    asset
}

/// Terms that every part of the setup agrees on, for a test to change before opening.
pub struct Plan {
    pub e: Env,
    pub address: Address,
    pub terms: Terms,
    pub roles: Roles,
}

pub fn plan() -> Plan {
    let e = Env::new_with_config(EnvTestConfig {
        capture_snapshot_at_drop: false,
    });
    e.mock_all_auths();
    e.ledger().set_timestamp(1_800_000_000);

    let token = || {
        let issuer = Address::generate(&e);
        e.register_stellar_asset_contract_v2(issuer).address()
    };
    let (currency, gold, euro) = (token(), token(), token());
    let (gold_symbol, euro_symbol) = (symbol_short!("XAU"), symbol_short!("EUR"));

    let feed = e.register(TestFeed, ());
    let prices = TestFeedClient::new(&e, &feed);
    prices.set(&gold_symbol, &GOLD);
    prices.set(&euro_symbol, &EURO);

    let sells = Map::from_array(
        &e,
        [
            (gold.clone(), gold_symbol.clone()),
            (euro.clone(), euro_symbol.clone()),
        ],
    );
    let desk = e.register(
        TestDesk,
        (feed.clone(), vec![&e, currency.clone()], sells, 5u32),
    );
    for token in [&currency, &gold, &euro] {
        StellarAssetClient::new(&e, token).mint(&desk, &(1_000_000 * UNIT));
    }

    let terms = Terms {
        name: text(&e, "Test Fund"),
        currency,
        share: restricted_asset(&e).address(),
        feed,
        desk,
        assets: vec![
            &e,
            AssetTerms {
                token: gold,
                symbol: gold_symbol,
                others: Vec::new(&e),
            },
            AssetTerms {
                token: euro,
                symbol: euro_symbol,
                others: Vec::new(&e),
            },
        ],
        payees: vec![&e, Address::generate(&e)],
        fee_payee: Address::generate(&e),
        name_check: None,
        required_lists: vec![&e, symbol_short!("OFAC"), symbol_short!("UN")],
        first_price: 10 * UNIT,
        min_subscription: 10 * UNIT,
        period: PERIOD,
        min_period: 0,
        tolerance_bps: 100,
        price_max_age: 900,
        price_max_still: 3_650 * DAY,
        silent_move_bps: 1_000,
        gate_bps: 1_000,
        gate_floor: 10 * UNIT,
        gate_max_wait: 12,
        exit_after: 90 * DAY,
        max_holding_bps: 5_000,
        cost_cap_bps: 100,
        fee_bps: 100,
        max_approval: 365 * DAY,
        stall: 7 * DAY,
        key_notice: 30 * DAY,
    };
    let roles = Roles {
        manager: Address::generate(&e),
        administrator: Address::generate(&e),
        reviewer: Address::generate(&e),
        officer: Address::generate(&e),
        agent: Address::generate(&e),
    };
    let address = Address::generate(&e);
    Plan {
        e,
        address,
        terms,
        roles,
    }
}

/// A plan with as many assets as a fund can hold, and a desk that sells them all.
pub fn widest_plan() -> Plan {
    let mut plan = plan();
    let e = plan.e.clone();
    for n in 2..8 {
        let symbol = Symbol::new(&e, &std::format!("A{n}"));
        let issuer = Address::generate(&e);
        let token = e.register_stellar_asset_contract_v2(issuer).address();
        StellarAssetClient::new(&e, &token).mint(&plan.terms.desk, &(1_000_000 * UNIT));
        plan.terms.assets.push_back(AssetTerms {
            token,
            symbol,
            others: Vec::new(&e),
        });
    }
    let mut sells = Map::new(&e);
    for asset in plan.terms.assets.iter() {
        TestFeedClient::new(&e, &plan.terms.feed).set(&asset.symbol, &GOLD);
        sells.set(asset.token, asset.symbol);
    }
    let currency = plan.terms.currency.clone();
    let desk = e.register(
        TestDesk,
        (plan.terms.feed.clone(), vec![&e, currency], sells, 0u32),
    );
    for asset in plan.terms.assets.iter() {
        StellarAssetClient::new(&e, &asset.token).mint(&desk, &(1_000 * UNIT));
    }
    plan.terms.desk = desk;
    plan
}

const COMPILED: &str = concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../target/wasm32v1-none/release/fund.wasm"
);

impl Plan {
    pub fn open(self) -> World {
        self.open_with(Fund)
    }

    /// Runs the compiled contract, to measure what a call really costs.
    pub fn open_compiled(self) -> World {
        let code = std::fs::read(COMPILED).expect("run `stellar contract build` first");
        // The test tools add up their own work over all calls, and that sum has a limit too.
        self.e.cost_estimate().budget().reset_unlimited();
        self.open_with(code.as_slice())
    }

    fn open_with<'a>(self, contract: impl Register + 'a) -> World {
        let Plan {
            e,
            address,
            terms,
            roles,
        } = self;
        StellarAssetClient::new(&e, &terms.share).set_admin(&address);
        e.register_at(&address, contract, (terms.clone(), roles.clone()));
        World {
            fund: FundClient::new(&e, &address),
            feed: TestFeedClient::new(&e, &terms.feed),
            dollar: TokenClient::new(&e, &terms.currency),
            share: TokenClient::new(&e, &terms.share),
            gold: TokenClient::new(&e, &terms.assets.get_unchecked(0).token),
            euro: TokenClient::new(&e, &terms.assets.get_unchecked(1).token),
            payee: terms.payees.get_unchecked(0),
            e,
            terms,
            roles,
        }
    }
}

impl World {
    pub fn new() -> World {
        plan().open()
    }

    pub fn now(&self) -> u64 {
        self.e.ledger().timestamp()
    }

    /// Lets time pass, with the feed still quoting the same prices.
    pub fn pass(&self, seconds: u64) {
        self.e.ledger().set_timestamp(self.now() + seconds);
        self.set_prices(GOLD, EURO);
    }

    pub fn set_prices(&self, gold: i128, euro: i128) {
        self.feed.set(&symbol_short!("XAU"), &gold);
        self.feed.set(&symbol_short!("EUR"), &euro);
    }

    pub fn print(&self, seed: u8) -> BytesN<32> {
        BytesN::from_array(&self.e, &[seed; 32])
    }

    /// Stands for the seal of a name. The fund does not look inside.
    pub fn seal(&self, name: &str) -> BytesN<32> {
        let name = soroban_sdk::Bytes::from_slice(&self.e, name.as_bytes());
        self.e.crypto().sha256(&name).to_bytes()
    }

    pub fn text(&self, s: &str) -> String {
        text(&self.e, s)
    }

    pub fn post_lists(&self) -> Vec<u32> {
        let post = |name: Symbol, seed| {
            let agent = &self.roles.agent;
            self.fund
                .post_list(agent, &name, &1_000, &self.print(seed), &self.print(seed))
        };
        vec![
            &self.e,
            post(symbol_short!("OFAC"), 1),
            post(symbol_short!("UN"), 2),
        ]
    }

    /// A new wallet with this many dollars, which nobody has approved.
    pub fn stranger(&self, dollars: i128) -> Address {
        let wallet = Address::generate(&self.e);
        StellarAssetClient::new(&self.e, &self.terms.currency).mint(&wallet, &(dollars * UNIT));
        wallet
    }

    /// A new wallet with this many dollars, screened and approved for a year.
    pub fn investor(&self, dollars: i128) -> Address {
        let wallet = self.stranger(dollars);
        let request = self.fund.ask_screening(&wallet, &self.seal("Ada Example"));
        let lists = self.post_lists();
        let agent = &self.roles.agent;
        self.fund
            .recommend(agent, &wallet, &request, &self.print(9), &lists);
        let until = self.now() + 365 * DAY;
        self.fund.decide(
            &self.roles.officer,
            &wallet,
            &request,
            &self.print(9),
            &true,
            &until,
        );
        wallet
    }

    pub fn close(&self) -> u32 {
        self.fund.close_period(&self.roles.administrator)
    }

    /// Closes the period and has its NAV proposed and approved at the feed's prices.
    pub fn price_period(&self) -> crate::Nav {
        self.price_period_at(&vec![&self.e, GOLD, EURO])
    }

    fn price_period_at(&self, prices: &Vec<i128>) -> crate::Nav {
        self.close();
        self.fund.propose_nav(&self.roles.administrator, prices);
        self.fund
            .approve_nav(&self.roles.reviewer, &self.waiting_nav())
    }

    /// An investor who has put this much in and collected the shares.
    pub fn holder(&self, dollars: i128) -> Address {
        self.holder_at(dollars, &vec![&self.e, GOLD, EURO])
    }

    /// The same, for a fund with other assets.
    pub fn holder_at(&self, dollars: i128, prices: &Vec<i128>) -> Address {
        let wallet = self.investor(dollars);
        let order = self.fund.subscribe(&wallet, &(dollars * UNIT));
        self.price_period_at(prices);
        self.fund.collect(&wallet, &order);
        wallet
    }

    /// What the feed says about one of the fund's assets, or what it said on the first day.
    fn live(&self, asset: u32) -> i128 {
        let symbol = self.terms.assets.get_unchecked(asset).symbol;
        let found = self.feed.lastprice(&test_feed::FeedAsset::Other(symbol));
        found.map_or(if asset == 1 { EURO } else { GOLD }, |found| found.price)
    }

    /// A purchase 0.1% above the live price, which suits the desk.
    pub fn buying(&self, asset: u32) -> crate::Purpose {
        crate::Purpose::Buy(asset, self.live(asset) * 1_001 / 1_000)
    }

    /// A sale 0.1% below the live price, which suits the desk.
    pub fn selling(&self, asset: u32) -> crate::Purpose {
        crate::Purpose::Sell(asset, self.live(asset) * 999 / 1_000)
    }

    /// Has a trade or a bill made, with every signature it needs.
    pub fn pay(&self, purpose: crate::Purpose, amount: i128) -> crate::Payment {
        let number = self.propose(purpose, amount);
        let payment = self.fund.payment(&number).unwrap();
        if payment.status == crate::PaymentStatus::Paid {
            return payment;
        }
        self.fund.approve_payment(&self.roles.reviewer, &number)
    }

    pub fn propose(&self, purpose: crate::Purpose, amount: i128) -> u32 {
        let memo = self.text("test");
        let manager = &self.roles.manager;
        self.fund.propose_payment(manager, &purpose, &amount, &memo)
    }

    /// The amount of the NAV that waits for a signature, or zero.
    pub fn waiting_nav(&self) -> i128 {
        self.fund.nav_waiting().map_or(0, |proposal| proposal.nav)
    }

    pub fn book(&self) -> crate::Book {
        self.fund.factsheet().book
    }

    /// The promises that hold after every call, whatever came before.
    pub fn check_promises(&self) {
        let book = self.book();
        let fund = &self.fund.address;
        let left = |line| book.left.get_unchecked(line);
        let dollars = book.cash + book.waiting + book.owed + left(0);
        assert!(book.cash >= 0 && book.waiting >= 0 && book.owed >= 0);
        assert!(self.dollar.balance(fund) >= dollars, "money is missing");
        assert!(self.gold.balance(fund) >= book.units.get_unchecked(0) + left(1));
        assert!(self.euro.balance(fund) >= book.units.get_unchecked(1) + left(2));
    }
}

/// Asserts that a call was refused for exactly this reason.
#[macro_export]
macro_rules! refused {
    ($call:expr, $why:ident) => {
        match $call {
            Err(Ok(why)) => assert_eq!(why, $crate::Error::$why),
            other => panic!("expected {:?}, got {:?}", $crate::Error::$why, other),
        }
    };
}
