//! Random calls by random people, most of them not allowed. After each one:
//!
//! 1. The fund holds at least the dollars and assets its books say.
//! 2. The shares on Stellar equal the shares in the books.
//! 3. Dollars left only through a trade near the live price, a countersigned payment, or to the
//!    investor they belong to.
//! 4. What investors can still collect is covered by the money set aside for them.
//! 5. Whatever investors left behind is still there and in the books, to the last unit.
//! 6. Nothing that happens after a period closed changes what its NAV is worked out from, unless
//!    the administrator closes it again.
//! 7. The manager traded alone only near the live price.
//! 8. The shares counted as leaving are those handed in and not yet paid.
//!
//! In a steady market where trades cost nothing, a share also keeps its price through all of
//! this, except for the management fee.
use std::vec::Vec as List;

use super::*;
use crate::{Closing, Nav, OrderKind, OrderStatus, PaymentStatus, Purpose, Standing};

/// A small repeatable random number generator (SplitMix64).
struct Dice(u64);

impl Dice {
    fn roll(&mut self, sides: u64) -> u64 {
        self.0 = self.0.wrapping_add(0x9E37_79B9_7F4A_7C15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        (z ^ (z >> 31)) % sides
    }

    fn pick<'a, T>(&mut self, from: &'a [T]) -> &'a T {
        &from[self.roll(from.len() as u64) as usize]
    }
}

struct Game {
    w: World,
    /// Prices never move, and nothing costs anything.
    steady: bool,
    dice: Dice,
    investors: List<Address>,
    people: List<Address>,
    gold: i128,
    /// How often each kind of call went through.
    done: [u32; 16],
}

impl Game {
    fn new(seed: u64, steady: bool) -> Game {
        let mut plan = plan();
        if steady {
            plan.find_desk(0);
        }
        plan.terms.gate_max_wait = 3;
        plan.terms.exit_after = 20 * DAY;
        plan.terms.required_lists = vec![&plan.e, symbol_short!("UN")];
        let w = plan.open();
        let investors: List<_> = (0..5).map(|_| w.investor(10_000)).collect();
        let r = w.roles.clone();
        let mut people = List::from([r.manager, r.administrator, r.reviewer, r.officer, r.agent]);
        people.extend(investors.iter().cloned());
        people.push(w.payee.clone());
        Game {
            w,
            steady,
            dice: Dice(seed),
            investors,
            people,
            gold: GOLD,
            done: [0; 16],
        }
    }

    /// The person who should make a call, or one time in eight anybody at all.
    fn caller(&mut self, right: &Address) -> Address {
        if self.dice.roll(8) == 0 {
            self.dice.pick(&self.people).clone()
        } else {
            right.clone()
        }
    }

    /// A price for a trade: mostly near one of the two assets', and now and then far away.
    fn price(&mut self, asset: u32) -> i128 {
        if self.steady {
            return [self.gold, EURO, EURO][asset as usize];
        }
        let near = [self.gold, EURO][self.dice.roll(2) as usize];
        let far = [10, 10, 100, 300][self.dice.roll(4) as usize];
        near * (1_000 + self.dice.roll(2 * far + 1) as i128 - far as i128) / 1_000
    }

    /// Any amount, from dust to more than the fund has.
    fn amount(&mut self) -> i128 {
        let size = 10i128.pow(self.dice.roll(11) as u32);
        size * (1 + self.dice.roll(9) as i128) + self.dice.roll(7) as i128 - 3
    }

    fn turn(&mut self) {
        let r = self.w.roles.clone();
        let book = self.w.book();
        let payment = 1 + self.dice.roll(book.payments as u64 + 1) as u32;
        let investor = self.dice.pick(&self.investors).clone();
        // Half the time one of the latest orders, which more can still happen to.
        let placed = orders(&self.w, &investor) as u64;
        let recent = self.dice.roll(2) * placed.saturating_sub(3);
        let order = (1 + recent + self.dice.roll(placed + 1 - recent)) as u32;
        let amount = self.amount();
        let memo = self.w.text("random");
        let kind = self.dice.roll(16) as usize;
        let fund = FundClient::new(&self.w.e, &self.w.fund.address);
        let went_through = match kind {
            0 => ok(fund.try_subscribe(&self.caller(&investor), &amount)),
            1 => ok(fund.try_redeem(&self.caller(&investor), &amount)),
            2 => ok(fund.try_cancel(&self.caller(&investor), &order)),
            3 => ok(fund.try_reclaim(&self.caller(&investor), &order)),
            4 => ok(fund.try_collect(&investor, &order)),
            5 => ok(fund.try_close_period(&self.caller(&r.administrator))),
            6 => {
                let prices = self.closing_prices();
                ok(fund.try_propose_nav(&self.caller(&r.administrator), &prices))
            }
            7 => {
                let who = self.caller(&r.reviewer);
                let nav = self.w.waiting_nav();
                if self.dice.roll(2) == 0 {
                    let _ = fund.try_confirm_without_feed(&self.caller(&r.officer), &nav);
                }
                ok(fund.try_approve_nav(&who, &nav)) || {
                    let _ = fund.try_reject_nav(&who, &memo);
                    false
                }
            }
            8 => {
                let payee = self.dice.pick(&self.people).clone();
                let asset = self.dice.roll(3) as u32;
                let purpose = match self.dice.roll(6) {
                    0 | 1 => Purpose::Buy(asset, self.price(asset)),
                    2 | 3 => Purpose::Sell(asset, self.price(asset)),
                    4 if !self.steady => Purpose::Expense(payee),
                    _ => Purpose::Fee,
                };
                let who = self.caller(&r.manager);
                let answer = fund.try_propose_payment(&who, &purpose, &amount, &memo);
                if let Ok(Ok(number)) = answer {
                    self.check_who_signed(number);
                }
                ok(answer)
            }
            9 => ok(fund.try_approve_payment(&self.caller(&r.reviewer), &payment)),
            10 => {
                let officer = self.caller(&r.officer);
                if self.dice.roll(4) == 0 {
                    ok(fund.try_freeze(&officer, &investor, &memo))
                } else {
                    self.renew(&investor);
                    let held = self.investors.clone();
                    held.iter().any(|who| ok(fund.try_unfreeze(&officer, who)))
                }
            }
            11 => {
                let (gold, dollar) = (self.w.gold.address.clone(), self.w.dollar.address.clone());
                let without = match self.dice.roll(4) {
                    0 => vec![&self.w.e, gold],
                    1 => vec![&self.w.e, dollar],
                    2 => vec![&self.w.e, gold, dollar],
                    _ => vec![&self.w.e],
                };
                let who = self.caller(&investor);
                let numbers = 1..=orders(&self.w, &who);
                let leave = |number| ok(fund.try_leave_in_kind(&who, &number, &without));
                numbers.rev().any(leave)
            }
            12 => {
                let caller = self.caller(&r.officer);
                ok(fund.try_end_approval(&caller, &investor))
            }
            13 => {
                if self.dice.roll(2) == 0 {
                    let _ = fund.try_reject_nav(&r.reviewer, &memo);
                }
                ok(fund.try_close_again(&self.caller(&r.administrator)))
            }
            14 => {
                fund.listen();
                let tokens = [&self.w.gold, &self.w.dollar].map(|token| token.address.clone());
                let token = self.dice.pick(&tokens);
                let w = &self.w;
                let send = |who: &Address| {
                    let numbers = 1..=orders(w, who);
                    let sent = numbers.map(|n| ok(fund.try_collect_left(who, &n, token)));
                    sent.filter(|sent| *sent).count() > 0
                };
                self.investors.iter().filter(|who| send(who)).count() > 0
            }
            _ => {
                let moved = self.gold * (97 + self.dice.roll(7) as i128) / 100;
                self.gold = if self.steady { GOLD } else { moved };
                self.w.pass(self.dice.roll(12 * DAY));
                self.w.set_prices(self.gold, EURO);
                if self.dice.roll(10) == 0 {
                    self.w.feed.forget(&symbol_short!("XAU"));
                }
                true
            }
        };
        self.done[kind] += went_through as u32;
    }

    /// What the manager may do alone is a trade within 1% of the live price, as long as that is
    /// within 10% of what the fund remembers. The fund has to make exactly those at once.
    fn check_who_signed(&self, number: u32) {
        let made = self.w.fund.payment(&number).unwrap();
        let alone = match made.purpose {
            Purpose::Buy(asset, price) | Purpose::Sell(asset, price) => {
                let (live, seen) = (made.live_price, self.w.book().seen);
                let last = seen.get_unchecked(asset).trusted;
                (price - live).abs() <= live / 100 && (live - last).abs() <= last / 10
            }
            _ => false,
        };
        assert_eq!(made.status == PaymentStatus::Paid, alone, "{made:?}");
    }

    /// What the NAV that is due will be worked out from.
    fn closing(&self) -> Option<Closing> {
        self.w.fund.closing().map(|closing| Closing {
            rejected: false,
            ..closing
        })
    }

    /// The prices of the moment the period closed, or now and then something else.
    fn closing_prices(&mut self) -> Vec<i128> {
        let silent = [self.gold, EURO];
        let mut prices = Vec::new(&self.w.e);
        let closing = self.w.fund.closing();
        for (asset, other) in silent.iter().enumerate() {
            let found = closing
                .as_ref()
                .map(|c| c.prices.get_unchecked(asset as u32));
            let right = match found {
                Some(found) if found.price > 0 => found.price,
                Some(found) if found.trusted > 0 => found.trusted,
                _ => *other,
            };
            let off = if self.dice.roll(8) == 0 { 1 } else { 0 };
            prices.push_back(right + off);
        }
        prices
    }

    /// Years go by in this game, so approvals run out and have to be renewed.
    fn renew(&self, investor: &Address) {
        let w = &self.w;
        let file = w.fund.wallet(investor).unwrap();
        if file.valid_until <= w.now() && file.standing == Standing::Approved {
            let request = w.fund.ask_screening(investor, &file.asked_name);
            let (until, why) = (w.now() + 365 * DAY, w.text("Renewed"));
            let officer = &w.roles.officer;
            w.fund
                .decide_unscreened(officer, investor, &request, &true, &until, &why);
        }
    }

    /// Everybody's dollars outside the fund and the desk.
    fn dollars(&self) -> List<i128> {
        let mut who = self.people.clone();
        who.push(self.w.terms.fee_payee.clone());
        who.iter().map(|who| self.w.dollar.balance(who)).collect()
    }

    fn check(&self) {
        let w = &self.w;
        w.check_promises();
        let book = w.book();
        let outside: i128 = self.investors.iter().map(|who| w.share.balance(who)).sum();
        let inside = w.share.balance(&w.fund.address);
        assert_eq!(outside + inside, book.shares, "shares differ");
    }

    /// Reads every order, so it runs only after the calls that change what is owed.
    fn check_owed(&self) {
        let w = &self.w;
        let book = w.book();
        let waiting = (1..=book.open_period).filter_map(|number| w.fund.period(&number));
        let leaving: i128 = waiting.map(|p| p.redeeming - p.redeemed).sum();
        assert_eq!(leaving, book.leaving, "shares on their way out");
        let mut to_collect = 0;
        let dollars = book.cash + book.waiting + book.owed;
        let mut kept = [
            (&w.dollar, dollars),
            (&w.gold, book.units.get_unchecked(0)),
            (&w.euro, book.units.get_unchecked(1)),
        ];
        for who in &self.investors {
            for number in 1..=orders(w, who) {
                let note = w.fund.note(who, &number);
                assert!(note.to_collect >= 0);
                if note.order.kind == OrderKind::Redeem {
                    to_collect += note.to_collect;
                }
                for left in note.order.left.iter() {
                    let place = kept
                        .iter_mut()
                        .find(|(token, _)| token.address == left.token);
                    place.unwrap().1 += left.amount;
                }
            }
        }
        assert!(to_collect <= book.owed, "{to_collect} of {}", book.owed);
        for ((token, amount), line) in kept.iter().zip(w.fund.reserves().iter()) {
            assert_eq!(token.address, line.token);
            assert_eq!(line.in_books, *amount, "not what the orders add up to");
            assert!(line.in_contract >= *amount, "missing");
        }
    }
}

fn orders(w: &World, who: &Address) -> u32 {
    w.fund.wallet(who).map_or(0, |file| file.orders)
}

fn ok<T, C, E>(result: Result<Result<T, C>, E>) -> bool {
    matches!(result, Ok(Ok(_)))
}

/// Plays one game to its end and says how often each kind of call went through.
fn play(seed: u64, steady: bool) -> [u32; 16] {
    let mut game = Game::new(seed, steady);
    let mut last: Option<Nav> = None;
    for _ in 0..3_000 {
        let before = game.dollars();
        let made = game.done[9];
        let before_collecting = game.done[4];
        let own = |game: &Game| [2, 3, 4, 11, 14].map(|kind| game.done[kind]);
        let taken_back = own(&game);
        let priced = game.done[7];
        let closing = game.closing();
        let (left_before, rest_before) = (game.done[11], game.done[14]);
        let again = game.done[13];
        game.turn();
        game.check();
        if closing.is_some() && game.done[7] == priced && game.done[13] == again {
            assert_eq!(game.closing(), closing, "a closed period changed");
        }
        let left = game.done[11] > left_before;
        let rest = game.done[14] > rest_before;
        if game.done[7] > priced || game.done[4] > before_collecting || left || rest {
            game.check_owed();
        }
        if steady && game.done[7] > priced {
            let nav = game.w.fund.nav_record(&game.w.book().priced).unwrap();
            check_price(&game.w, last.as_ref(), &nav);
            last = Some(nav);
        }

        // Who has more dollars than before, and was that allowed?
        let after = game.dollars();
        let richer: List<_> = (0..after.len())
            .filter(|i| after[*i] > before[*i])
            .collect();
        let countersigned = game.done[9] > made;
        let own_money = own(&game) != taken_back;
        for i in richer {
            let is_investor = (5..10).contains(&i);
            let allowed = if is_investor {
                own_money
            } else {
                countersigned
            };
            assert!(allowed, "person {i} was paid");
        }
    }
    std::println!("calls that went through: {:?}", game.done);
    let done = game.done;
    leave(game);
    done
}

/// In a steady market a share loses the management fee and nothing else, whoever came, left or
/// traded since the NAV before.
fn check_price(w: &World, before: Option<&Nav>, nav: &Nav) {
    let last = match before {
        Some(last) if last.shares > UNIT && nav.shares > UNIT => last,
        _ => return,
    };
    let time = (nav.closed_at - last.closed_at) as i128;
    let fee = last.share_price * time / (100 * 365 * DAY as i128);
    let off = nav.share_price - (last.share_price - fee);
    assert!(
        off.abs() < 5_000,
        "a share is worth {off} more than it should"
    );
    // What the fund has today is what its books say after everybody is dealt with.
    let book = w.book();
    let worth = |asset, price| book.units.get_unchecked(asset) * price / PRICE;
    let whole = book.cash - book.fees_due + worth(0, GOLD) + worth(1, EURO);
    assert!((whole - book.net_assets).abs() < UNIT / 100);
}

/// A game in which every kind of call went through at least once.
fn play_all(seed: u64) {
    let done = play(seed, false);
    assert!(done.iter().all(|n| *n > 0), "unused: {done:?}");
}

/// At the end everyone is unfrozen and leaves, and everyone gets their money.
fn leave(game: Game) {
    let Game {
        w, investors, gold, ..
    } = game;
    let r = &w.roles;
    let _ = w.fund.try_reject_nav(&r.reviewer, &w.text("Winding up"));
    w.set_prices(gold, EURO);
    let _ = w.fund.try_close_again(&r.administrator);
    // A period may still wait for its NAV. Its prices are those of the day it closed.
    let sign = |w: &World| {
        let closing = w.fund.closing().unwrap();
        let right = |i, now| match closing.prices.get_unchecked(i) {
            found if found.price > 0 => found.price,
            found if found.trusted > 0 => found.trusted,
            _ => now,
        };
        let prices = vec![&w.e, right(0, gold), right(1, EURO)];
        let nav = w.fund.propose_nav(&r.administrator, &prices);
        if nav.feed_silent {
            w.fund.confirm_without_feed(&r.officer, &nav.nav);
        }
        w.fund.approve_nav(&r.reviewer, &nav.nav);
        nav.feed_silent
    };
    if w.fund.closing().is_some() {
        sign(&w);
    }
    for who in &investors {
        let _ = w.fund.try_unfreeze(&r.officer, who);
    }
    for asset in 0..2 {
        let units = w.book().units.get_unchecked(asset);
        if units > 0 {
            w.pay(w.selling(asset), units);
        }
    }
    let next = |w: &World| {
        w.close();
        assert!(!sign(w));
    };
    let collect_all = |w: &World| {
        for who in &investors {
            for number in 1..=orders(w, who) {
                let _ = w.fund.try_collect(who, &number);
            }
        }
    };
    w.e.ledger().set_timestamp(w.now() + w.terms.price_max_age);
    w.set_prices(gold, EURO);
    next(&w);
    next(&w);
    collect_all(&w);
    for who in &investors {
        let shares = w.share.balance(who);
        if shares > 0 {
            w.fund.redeem(who, &shares);
        }
    }
    for _ in 0..5 {
        next(&w);
    }
    collect_all(&w);

    let book = w.book();
    assert_eq!(book.shares, 0, "a share was left behind");
    assert_eq!(book.waiting, 0);
    assert!(book.owed < 1_000, "only rounding is left: {}", book.owed);
    for who in &investors {
        for number in 1..=orders(&w, who) {
            let status = w.fund.note(who, &number).order.status;
            assert_ne!(status, OrderStatus::Live, "order {number}");
        }
    }
    w.check_promises();
}

/// More games than the everyday tests need: `cargo test many_random_games -- --ignored`.
#[test]
#[ignore]
fn many_random_games() {
    let first = std::env::var("SEED").map_or(100, |seed| seed.parse().unwrap());
    for seed in first..first + 3 {
        play(seed, seed % 2 == 0);
    }
}

#[test]
fn random_calls_in_a_steady_market() {
    play(5, true);
}

#[test]
fn random_calls_1() {
    play_all(1);
}

#[test]
fn random_calls_2() {
    play_all(2);
}

#[test]
fn random_calls_3() {
    play_all(3);
}

#[test]
fn random_calls_4() {
    play_all(4);
}
