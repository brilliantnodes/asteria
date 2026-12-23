use soroban_sdk::contracterror;

/// Every way the fund can say no. The number is what a failed transaction shows.
#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    // Who is asking
    NotManager = 1,
    NotAdministrator = 2,
    NotReviewer = 3,
    NotOfficer = 4,
    NotAgent = 5,
    NotARoleHolder = 6,

    // Opening the fund
    BadTerms = 10,
    RolesNotDistinct = 11,
    /// The share asset would let unapproved wallets hold it.
    ShareNotRestricted = 12,
    /// The fund is not the only administrator of its share asset.
    ShareNotOurs = 13,

    // Screening
    NothingAsked = 20,
    /// The agent has not screened this request, so the officer has nothing to decide on.
    NotScreened = 21,
    WalletNotApproved = 22,
    WalletFrozen = 23,
    ApprovalExpired = 24,
    RoleHolderCannotInvest = 25,
    /// A required sanctions list is missing, or a newer copy has been posted.
    ListsNotCurrent = 26,
    BadExpiry = 27,
    /// The reason is empty, or a text is longer than the fund keeps.
    BadText = 28,
    /// The investor has asked again since, so this is about a request that is gone.
    RequestChanged = 29,

    // Dealing
    BadAmount = 30,
    BelowMinimum = 31,
    OrderNotFound = 32,
    OrderFinished = 33,
    /// The period has closed, so its orders are locked in.
    PeriodClosed = 34,
    PeriodNotOver = 35,
    EarlierPeriodNotPriced = 36,
    NotStalled = 37,
    NothingToCollect = 38,

    // Net asset value
    NothingToPrice = 40,
    NavAlreadyWaiting = 41,
    NoNavWaiting = 42,
    BadPrices = 43,
    /// A proposed price is too far from the price feed.
    PriceOutsideTolerance = 44,
    /// The price feed is silent, so the officer must confirm as a third signature.
    OfficerMustConfirm = 45,
    ConfirmationNotNeeded = 46,
    NavNotPositive = 47,
    /// The NAV being signed is not the one that is waiting.
    NavChanged = 48,

    // Payments
    PaymentNotFound = 50,
    PaymentFinished = 51,
    PayeeNotListed = 52,
    /// Expenses and trading costs would pass the limit for this period.
    OverCostCap = 53,
    OverFeesDue = 54,
    NotEnoughCash = 55,
    NotEnoughUnits = 56,
    /// Investing needs a live price feed.
    FeedSilent = 57,
    /// The exchange returned less than the price feed says it is worth.
    UnfairExchange = 58,
    OverHoldingLimit = 59,
    /// No money moves while a net asset value is waiting for approval.
    NavIsWaiting = 60,

    // Replacing a key
    KeyInUse = 70,
    NoKeyChange = 71,
    KeyChangeWaiting = 72,
    NoticeNotOver = 73,
    /// The change being signed is not the one that is waiting.
    KeyChangeDiffers = 74,
}
