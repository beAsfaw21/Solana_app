use anchor_lang::prelude::*;

#[error_code]
pub enum PulseError {
    #[msg("Protocol is currently paused by platform configuration")]
    ProtocolPaused,
    #[msg("Invalid market timestamps: close must exceed open")]
    InvalidTimestamps,
    #[msg("Market is not open for participation")]
    MarketNotOpen,
    #[msg("Market participation window has closed")]
    MarketClosed,
    #[msg("Market is not ready to lock yet")]
    MarketNotReadyToLock,
    #[msg("Invalid market lifecycle state transition")]
    InvalidStateTransition,
    #[msg("Participation amount must be greater than zero")]
    InvalidAmount,
    #[msg("Cannot switch prediction side on an existing market participation")]
    SideMismatch,
    #[msg("Unauthorized resolver or platform authority")]
    UnauthorizedResolver,
    #[msg("Market has already been settled")]
    AlreadySettled,
    #[msg("Payout or refund has already been claimed")]
    AlreadyClaimed,
    #[msg("Market has not been settled yet")]
    MarketNotSettled,
    #[msg("User did not hold a winning or refundable position")]
    NothingToClaim,
    #[msg("Pyth oracle price feed is stale")]
    StaleOraclePrice,
    #[msg("Pyth oracle confidence interval exceeds protocol bounds")]
    ConfidenceTooWide,
    #[msg("Checked arithmetic overflow")]
    ArithmeticOverflow,
}
