#![cfg(test)]
extern crate std;

use super::*;
use soroban_sdk::{
    contract, contractimpl, contracttype,
    testutils::{Address as _, AuthorizedFunction, Ledger},
    Address, Bytes, BytesN, Env, IntoVal,
};

#[contracttype]
#[derive(Clone)]
pub struct Moved {
    pub from: Address,
    pub to: Address,
    pub data: Bytes,
}

/// Stand-in for a confidential token: records the transfer and requires the sender's auth, like the real one.
#[contract]
pub struct MockToken;

#[contractimpl]
impl MockToken {
    pub fn confidential_transfer(e: Env, from: Address, to: Address, data: Bytes) {
        from.require_auth();
        let mut log: soroban_sdk::Vec<Moved> = e.storage().instance().get(&0u32).unwrap_or(soroban_sdk::Vec::new(&e));
        log.push_back(Moved { from, to, data });
        e.storage().instance().set(&0u32, &log);
    }
    pub fn moved(e: Env) -> soroban_sdk::Vec<Moved> {
        e.storage().instance().get(&0u32).unwrap_or(soroban_sdk::Vec::new(&e))
    }
}

struct Setup {
    e: Env,
    swap: CofferSwapClient<'static>,
    ta: Address,
    tb: Address,
    taker: Address,
    maker: Address,
}

fn setup() -> Setup {
    let e = Env::default();
    e.mock_all_auths();
    e.ledger().set_sequence_number(1_000);
    let swap_id = e.register(CofferSwap, ());
    let ta = e.register(MockToken, ());
    let tb = e.register(MockToken, ());
    let swap = CofferSwapClient::new(&e, &swap_id);
    let taker = Address::generate(&e);
    let maker = Address::generate(&e);
    Setup { e, swap, ta, tb, taker, maker }
}

fn qid(e: &Env, b: u8) -> BytesN<32> {
    BytesN::from_array(e, &[b; 32])
}

#[test]
fn settles_both_legs_and_binds_counterparty_leg() {
    let s = setup();
    let (da, db) = (Bytes::from_slice(&s.e, b"leg-a"), Bytes::from_slice(&s.e, b"leg-b"));
    let q = qid(&s.e, 1);
    s.swap.settle(&q, &1_100, &s.taker, &s.ta, &da, &s.maker, &s.tb, &db);
    let auths = s.e.auths();

    let a = MockTokenClient::new(&s.e, &s.ta).moved();
    let b = MockTokenClient::new(&s.e, &s.tb).moved();
    assert_eq!(a.len(), 1);
    assert_eq!(b.len(), 1);
    assert_eq!(a.get(0).unwrap().from, s.taker);
    assert_eq!(a.get(0).unwrap().to, s.maker);
    assert_eq!(b.get(0).unwrap().from, s.maker);
    assert_eq!(b.get(0).unwrap().to, s.taker);
    assert!(s.swap.is_settled(&q));

    // Each side's authorization carries the hash of the other side's leg.
    let hb: BytesN<32> = s.e.crypto().sha256(&db).into();
    let ha: BytesN<32> = s.e.crypto().sha256(&da).into();
    let find = |who: &Address| auths.iter().find(|(a, _)| a == who).unwrap().1.clone();
    let t = find(&s.taker);
    match t.function {
        AuthorizedFunction::Contract((_, f, args)) => {
            assert_eq!(f, Symbol::new(&s.e, "settle"));
            assert_eq!(args, (q.clone(), 1_100u32, s.ta.clone(), s.maker.clone(), s.tb.clone(), hb).into_val(&s.e));
        }
        _ => panic!("taker auth"),
    }
    assert_eq!(t.sub_invocations.len(), 1);
    let m = find(&s.maker);
    match m.function {
        AuthorizedFunction::Contract((_, _, args)) => {
            assert_eq!(args, (q, 1_100u32, s.tb.clone(), s.taker.clone(), s.ta.clone(), ha).into_val(&s.e));
        }
        _ => panic!("maker auth"),
    }
}

#[test]
fn rejects_replay() {
    let s = setup();
    let d = Bytes::from_slice(&s.e, b"x");
    let q = qid(&s.e, 2);
    s.swap.settle(&q, &1_100, &s.taker, &s.ta, &d, &s.maker, &s.tb, &d);
    let r = s.swap.try_settle(&q, &1_100, &s.taker, &s.ta, &d, &s.maker, &s.tb, &d);
    assert_eq!(r.err().unwrap().unwrap(), Error::QuoteUsed.into());
}

#[test]
fn rejects_expired_quote() {
    let s = setup();
    let d = Bytes::from_slice(&s.e, b"x");
    let r = s.swap.try_settle(&qid(&s.e, 3), &999, &s.taker, &s.ta, &d, &s.maker, &s.tb, &d);
    assert_eq!(r.err().unwrap().unwrap(), Error::QuoteExpired.into());
}

#[test]
fn rejects_expiry_too_far() {
    let s = setup();
    let d = Bytes::from_slice(&s.e, b"x");
    let r = s.swap.try_settle(&qid(&s.e, 4), &(1_000 + MAX_QUOTE_WINDOW + 1), &s.taker, &s.ta, &d, &s.maker, &s.tb, &d);
    assert_eq!(r.err().unwrap().unwrap(), Error::ExpiryTooFar.into());
}

#[test]
fn rejects_same_token_and_same_party() {
    let s = setup();
    let d = Bytes::from_slice(&s.e, b"x");
    let r = s.swap.try_settle(&qid(&s.e, 5), &1_100, &s.taker, &s.ta, &d, &s.maker, &s.ta, &d);
    assert_eq!(r.err().unwrap().unwrap(), Error::SameToken.into());
    let r = s.swap.try_settle(&qid(&s.e, 6), &1_100, &s.taker, &s.ta, &d, &s.taker, &s.tb, &d);
    assert_eq!(r.err().unwrap().unwrap(), Error::SameParty.into());
}

#[test]
fn replay_guard_outlives_quote_window() {
    let s = setup();
    let d = Bytes::from_slice(&s.e, b"x");
    let q = qid(&s.e, 7);
    s.swap.settle(&q, &(1_000 + MAX_QUOTE_WINDOW), &s.taker, &s.ta, &d, &s.maker, &s.tb, &d);
    s.e.ledger().set_sequence_number(1_000 + MAX_QUOTE_WINDOW);
    assert!(s.swap.is_settled(&q));
    let r = s.swap.try_settle(&q, &(1_000 + MAX_QUOTE_WINDOW), &s.taker, &s.ta, &d, &s.maker, &s.tb, &d);
    assert_eq!(r.err().unwrap().unwrap(), Error::QuoteUsed.into());
}
