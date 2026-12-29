use soroban_sdk::contracterror;

/// Every way the fund can say no. The number is what a failed transaction shows, and the
/// sentence above it is what the web page tells the person.
#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    // Who is asking
    /// Only the manager can propose or withdraw a payment.
    NotManager = 1,
    /// Only the administrator can propose a net asset value.
    NotAdministrator = 2,
    /// Only the reviewer can approve this, and nobody else holds that key.
    NotReviewer = 3,
    /// Only the compliance officer can decide who may hold shares.
    NotOfficer = 4,
    /// Only the screening agent can record a screening.
    NotAgent = 5,
    /// Only certain role holders can do this, and never for their own role.
    NotARoleHolder = 6,

    // Ten to nineteen stay free. Stellar's own assets refuse with ten to fifteen, and a fund
    // passes those on.

    // Screening
    /// This wallet has no request waiting for a decision.
    NothingAsked = 20,
    /// The agent has not screened this request, so the officer has nothing to decide on.
    NotScreened = 21,
    /// The compliance officer has not approved this wallet.
    WalletNotApproved = 22,
    /// The compliance officer has frozen this wallet.
    WalletFrozen = 23,
    /// The approval has run out. The wallet can still leave, but not put money in.
    ApprovalExpired = 24,
    /// People who run the fund cannot invest in it.
    RoleHolderCannotInvest = 25,
    /// A required sanctions list is missing, or a newer copy has been posted.
    ListsNotCurrent = 26,
    /// An approval needs an end date, and not one too far away.
    BadExpiry = 27,
    /// The reason is empty, or a text is longer than the fund keeps.
    BadText = 28,
    /// The investor has asked again since, or the agent has filed another report, so this is
    /// about a request that is gone.
    RequestChanged = 29,

    // Dealing
    /// The amount, and the price of a trade, must be more than zero.
    BadAmount = 30,
    /// This is less than the smallest subscription the fund takes.
    BelowMinimum = 31,
    /// This wallet has no order with that number.
    OrderNotFound = 32,
    /// This order is already settled, cancelled or taken back.
    OrderFinished = 33,
    /// This period is over, so its orders are locked in. New ones go into the next period, which
    /// opens when this one is closed.
    PeriodClosed = 34,
    /// The period is not over yet, or its end is so near that the feed's price could be older.
    PeriodNotOver = 35,
    /// The period before this one still waits for its net asset value.
    EarlierPeriodNotPriced = 36,
    /// An order can be taken back only when its price is long overdue.
    NotStalled = 37,
    /// There is nothing to collect on this order yet.
    NothingToCollect = 38,
    /// The fund has all the closing prices, they are not old, and nobody has rejected them, so
    /// the period stays closed as it is.
    ClosingStands = 39,

    // Net asset value
    /// No closed period is waiting for a net asset value.
    NothingToPrice = 40,
    /// A net asset value is already waiting for the reviewer.
    NavAlreadyWaiting = 41,
    /// No net asset value is waiting to be signed.
    NoNavWaiting = 42,
    /// There must be one price above zero for each asset the fund holds.
    BadPrices = 43,
    /// A proposed price is not exactly the closing price that the fund stored for this period.
    NotTheClosingPrice = 44,
    /// The price feed was silent at the close, so the officer must confirm as a third signature.
    OfficerMustConfirm = 45,
    /// The fund has a closing price for everything it held, so no third signature is needed.
    ConfirmationNotNeeded = 46,
    /// The fund would be worth nothing, so no share can have a price.
    NavNotPositive = 47,
    /// The NAV being signed is not the one that is waiting.
    NavChanged = 48,
    /// There is no closing price, and this one is too far from the last that counted.
    TooFarFromLastPrice = 49,
    /// The closing prices are too old to sign. The administrator has to close the period again.
    ClosingTooOld = 60,

    // Payments
    /// There is no payment with that number.
    PaymentNotFound = 50,
    /// This payment is already made, declined or withdrawn.
    PaymentFinished = 51,
    /// The payee is not in the fund's terms, so no signature can pay them.
    PayeeNotListed = 52,
    /// Expenses and trading costs would pass the limit for this period.
    OverCostCap = 53,
    /// The fund can pay only the management fee already earned.
    OverFeesDue = 54,
    /// The fund does not have that much of its own cash. Investors' waiting money does not count.
    NotEnoughCash = 55,
    /// The fund does not hold that much of the asset.
    NotEnoughUnits = 56,
    /// Investing needs a live price feed.
    FeedSilent = 57,
    /// The exchange returned less than the agreed price.
    UnfairExchange = 58,
    /// One asset would become too large a part of the fund.
    OverHoldingLimit = 59,
    /// Investors who want to leave come first: a redemption is overdue, or some wait for the net
    /// asset value of a closed period. Until they are paid the fund can sell, but not buy.
    RedeemersFirst = 61,
    /// The desk did not make the exchange.
    ExchangeFailed = 62,

    // Replacing a key
    /// The fund already knows this address, so it cannot take a role.
    KeyInUse = 70,
    /// No key change is waiting.
    NoKeyChange = 71,
    /// Another key change is still waiting, or this person has already signed.
    KeyChangeWaiting = 72,
    /// The notice period for the new key is not over.
    NoticeNotOver = 73,
    /// The change being signed is not the one that is waiting.
    KeyChangeDiffers = 74,

    // Leaving without anybody's help
    /// This redemption has not waited long enough to be taken in kind.
    StillInLine = 80,
    /// Only a redemption that is not fully paid can be taken in kind.
    NothingWaiting = 81,

    // Sealed names
    /// The name has not been proved to be missing from every required list.
    NameNotProved = 90,
    /// This proof does not show that the sealed name is missing from the list.
    ProofDoesNotHold = 91,

    // Opening the fund
    /// The terms do not make a sound fund.
    BadTerms = 100,
    /// One person cannot hold two roles, or be paid by the fund they run.
    RolesNotDistinct = 101,
    /// The share asset would let unapproved wallets hold it.
    ShareNotRestricted = 102,
    /// The fund is not the only administrator of its share asset.
    ShareNotOurs = 103,
}
