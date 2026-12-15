#![no_std]
//! Coffer RFQ settler.
//!
//! A swap has two confidential legs: the taker pays `token_a` to the maker and the maker pays `token_b` to the
//! taker. Both legs run inside ONE `settle` call, so either both land or neither does.
//!
//! Authorization model:
//! - The taker authorizes `(quote_id, expiry_ledger, token_a, maker, token_b, sha256(data_b))` plus his own
//!   `confidential_transfer` sub-call. Binding the hash of the maker's leg means the maker can't swap in a
//!   different (smaller) payment after the taker has checked it and signed.
//! - The maker authorizes `(quote_id, expiry_ledger, token_b, taker, token_a, sha256(data_a))` plus his own
//!   `confidential_transfer` sub-call, so the taker's leg is fixed too.
//! - Each quote id settles at most once; expired quotes and quotes too far in the future are rejected.
use soroban_sdk::{contract, contracterror, contractevent, contractimpl, panic_with_error, vec, Address, Bytes, BytesN, Env, IntoVal, Symbol};

/// Longest quote lifetime, in ledgers (~24 hours at 5 s per ledger).
pub const MAX_QUOTE_WINDOW: u32 = 17_280;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    QuoteExpired = 1,
    QuoteUsed = 2,
    SameToken = 3,
    SameParty = 4,
    ExpiryTooFar = 5,
}

#[contractevent(topics = ["settled"])]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Settled {
    #[topic]
    pub quote_id: BytesN<32>,
    pub taker: Address,
    pub token_a: Address,
    pub maker: Address,
    pub token_b: Address,
}

#[contract]
pub struct CofferSwap;

fn used_key(e: &Env, quote_id: &BytesN<32>) -> (Symbol, BytesN<32>) {
    (Symbol::new(e, "q"), quote_id.clone())
}

#[contractimpl]
impl CofferSwap {
    /// Settle a quote: taker pays `token_a` (`data_a` = taker's transfer proof), maker pays `token_b` (`data_b`).
    #[allow(clippy::too_many_arguments)]
    pub fn settle(
        e: Env,
        quote_id: BytesN<32>,
        expiry_ledger: u32,
        taker: Address,
        token_a: Address,
        data_a: Bytes,
        maker: Address,
        token_b: Address,
        data_b: Bytes,
    ) {
        let now = e.ledger().sequence();
        if now > expiry_ledger {
            panic_with_error!(&e, Error::QuoteExpired);
        }
        if expiry_ledger > now.saturating_add(MAX_QUOTE_WINDOW) {
            panic_with_error!(&e, Error::ExpiryTooFar);
        }
        if token_a == token_b {
            panic_with_error!(&e, Error::SameToken);
        }
        if taker == maker {
            panic_with_error!(&e, Error::SameParty);
        }
        let key = used_key(&e, &quote_id);
        if e.storage().temporary().has(&key) {
            panic_with_error!(&e, Error::QuoteUsed);
        }

        let hash_a: BytesN<32> = e.crypto().sha256(&data_a).into();
        let hash_b: BytesN<32> = e.crypto().sha256(&data_b).into();
        taker.require_auth_for_args((quote_id.clone(), expiry_ledger, token_a.clone(), maker.clone(), token_b.clone(), hash_b).into_val(&e));
        maker.require_auth_for_args((quote_id.clone(), expiry_ledger, token_b.clone(), taker.clone(), token_a.clone(), hash_a).into_val(&e));

        // Mark used before calling out. The entry outlives any quote this contract accepts.
        e.storage().temporary().set(&key, &true);
        e.storage().temporary().extend_ttl(&key, MAX_QUOTE_WINDOW + 100, MAX_QUOTE_WINDOW + 100);

        let f = Symbol::new(&e, "confidential_transfer");
        e.invoke_contract::<()>(&token_a, &f, vec![&e, taker.into_val(&e), maker.into_val(&e), data_a.into_val(&e)]);
        e.invoke_contract::<()>(&token_b, &f, vec![&e, maker.into_val(&e), taker.into_val(&e), data_b.into_val(&e)]);

        Settled { quote_id, taker, token_a, maker, token_b }.publish(&e);
    }

    /// True once `quote_id` has settled (while its replay guard is live).
    pub fn is_settled(e: Env, quote_id: BytesN<32>) -> bool {
        e.storage().temporary().has(&used_key(&e, &quote_id))
    }
}

#[cfg(test)]
mod test;
