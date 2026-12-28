/**
 * js/fsm.js
 * Rust-inspired Algebraic Result Type & Declarative Finite State Machines (FSM)
 *
 * All states and legal transitions are declared strictly as frozen data tables.
 * Unlisted (state, event) pairs or failed guards never mutate state and always
 * return Result.Err('ILLEGAL_TRANSITION' | 'GUARD_REJECTED').
 */
(function (root) {
  'use strict';

  // -------------------------------------------------------------------------
  // 1. Rust-style Result<T, E> Tagged Union (Immutable)
  // -------------------------------------------------------------------------
  function Ok(value) {
    return Object.freeze({ ok: true, value: value, error: null });
  }

  function Err(code, detail) {
    return Object.freeze({
      ok: false,
      value: null,
      error: Object.freeze({ code: code, detail: detail || null })
    });
  }

  // -------------------------------------------------------------------------
  // 2. Game Phase FSM Table (3 Stages + Finale Reveal)
  // -------------------------------------------------------------------------
  const GAME_STATES = Object.freeze({
    STAGE_1_STALL: 'STAGE_1_STALL',
    STAGE_2_RESTAURANT: 'STAGE_2_RESTAURANT',
    STAGE_3_ROYAL_PARTY: 'STAGE_3_ROYAL_PARTY',
    FINALE_PAINTING: 'FINALE_PAINTING'
  });

  const GAME_EVENTS = Object.freeze({
    COMPLETE_STAGE_1: 'COMPLETE_STAGE_1',
    COMPLETE_STAGE_2: 'COMPLETE_STAGE_2',
    COMPLETE_STAGE_3: 'COMPLETE_STAGE_3',
    RESET_GAME: 'RESET_GAME'
  });

  const GAME_PHASE_TABLE = Object.freeze([
    Object.freeze({
      from: GAME_STATES.STAGE_1_STALL,
      event: GAME_EVENTS.COMPLETE_STAGE_1,
      guard: 'stage1OrdersMet',
      to: GAME_STATES.STAGE_2_RESTAURANT
    }),
    Object.freeze({
      from: GAME_STATES.STAGE_2_RESTAURANT,
      event: GAME_EVENTS.COMPLETE_STAGE_2,
      guard: 'stage2OrdersMet',
      to: GAME_STATES.STAGE_3_ROYAL_PARTY
    }),
    Object.freeze({
      from: GAME_STATES.STAGE_3_ROYAL_PARTY,
      event: GAME_EVENTS.COMPLETE_STAGE_3,
      guard: 'stage3OrdersMet',
      to: GAME_STATES.FINALE_PAINTING
    }),
    Object.freeze({
      from: '*',
      event: GAME_EVENTS.RESET_GAME,
      guard: null,
      to: GAME_STATES.STAGE_1_STALL
    })
  ]);

  const GAME_PHASE_GUARDS = Object.freeze({
    stage1OrdersMet: function (ctx) { return ctx && ctx.servedInStage >= 3; },
    stage2OrdersMet: function (ctx) { return ctx && ctx.servedInStage >= 5; },
    stage3OrdersMet: function (ctx) { return ctx && ctx.servedInStage >= 4; }
  });

  // -------------------------------------------------------------------------
  // 3. Cooking Vessel FSM Table (Pot & Plates)
  //    Includes un-auto-corrected overload failure state: FOAM_OVERFLOW_LOCKED
  // -------------------------------------------------------------------------
  const VESSEL_STATES = Object.freeze({
    EMPTY: 'EMPTY',
    PREP_1: 'PREP_1',
    PREP_2: 'PREP_2',
    PREP_3_MAX: 'PREP_3_MAX',
    COOKED_READY: 'COOKED_READY',
    FOAM_OVERFLOW_LOCKED: 'FOAM_OVERFLOW_LOCKED'
  });

  const VESSEL_EVENTS = Object.freeze({
    ADD_INGREDIENT: 'ADD_INGREDIENT',
    FINISH_DISH: 'FINISH_DISH',
    SERVE_EARNEST: 'SERVE_EARNEST',
    SERVE_RUNAWAY: 'SERVE_RUNAWAY',
    SPILL_ON_COUNTER: 'SPILL_ON_COUNTER',
    FORCE_BOILOVER_LOCK: 'FORCE_BOILOVER_LOCK',
    CLEAN_FOAM: 'CLEAN_FOAM',
    RESET: 'RESET'
  });

  const VESSEL_TRANSITION_TABLE = Object.freeze([
    Object.freeze({
      from: VESSEL_STATES.EMPTY,
      event: VESSEL_EVENTS.ADD_INGREDIENT,
      guard: 'hasValidIngredient',
      to: VESSEL_STATES.PREP_1
    }),
    Object.freeze({
      from: VESSEL_STATES.PREP_1,
      event: VESSEL_EVENTS.ADD_INGREDIENT,
      guard: 'hasValidIngredient',
      to: VESSEL_STATES.PREP_2
    }),
    Object.freeze({
      from: VESSEL_STATES.PREP_2,
      event: VESSEL_EVENTS.ADD_INGREDIENT,
      guard: 'hasValidIngredient',
      to: VESSEL_STATES.PREP_3_MAX
    }),
    // 4th ingredient crammed into a 3/3 full vessel causes un-auto-corrected overload failure!
    Object.freeze({
      from: VESSEL_STATES.PREP_3_MAX,
      event: VESSEL_EVENTS.ADD_INGREDIENT,
      guard: 'hasValidIngredient',
      to: VESSEL_STATES.FOAM_OVERFLOW_LOCKED
    }),
    // 1..3 ingredients ALWAYS succeed when finished into a dish
    Object.freeze({
      from: VESSEL_STATES.PREP_1,
      event: VESSEL_EVENTS.FINISH_DISH,
      guard: null,
      to: VESSEL_STATES.COOKED_READY
    }),
    Object.freeze({
      from: VESSEL_STATES.PREP_2,
      event: VESSEL_EVENTS.FINISH_DISH,
      guard: null,
      to: VESSEL_STATES.COOKED_READY
    }),
    Object.freeze({
      from: VESSEL_STATES.PREP_3_MAX,
      event: VESSEL_EVENTS.FINISH_DISH,
      guard: null,
      to: VESSEL_STATES.COOKED_READY
    }),
    // Serving or spilling from COOKED_READY
    Object.freeze({
      from: VESSEL_STATES.COOKED_READY,
      event: VESSEL_EVENTS.SERVE_EARNEST,
      guard: 'droppedInsideSeatZone',
      to: VESSEL_STATES.EMPTY
    }),
    Object.freeze({
      from: VESSEL_STATES.COOKED_READY,
      event: VESSEL_EVENTS.SERVE_RUNAWAY,
      guard: 'droppedInsideSeatZone',
      to: VESSEL_STATES.EMPTY
    }),
    Object.freeze({
      from: VESSEL_STATES.COOKED_READY,
      event: VESSEL_EVENTS.SPILL_ON_COUNTER,
      guard: 'droppedOutsideSeatAndVesselZone',
      to: VESSEL_STATES.EMPTY
    }),
    // Kitchen max mess chain can lock an active pot in foam
    Object.freeze({
      from: VESSEL_STATES.COOKED_READY,
      event: VESSEL_EVENTS.ADD_INGREDIENT,
      guard: 'hasValidIngredient',
      to: VESSEL_STATES.FOAM_OVERFLOW_LOCKED
    }),
    Object.freeze({
      from: VESSEL_STATES.EMPTY,
      event: VESSEL_EVENTS.FORCE_BOILOVER_LOCK,
      guard: 'messAtMaximum',
      to: VESSEL_STATES.FOAM_OVERFLOW_LOCKED
    }),
    // Only popping bubbles or wiping with sponge unlocks FOAM_OVERFLOW_LOCKED
    Object.freeze({
      from: VESSEL_STATES.FOAM_OVERFLOW_LOCKED,
      event: VESSEL_EVENTS.CLEAN_FOAM,
      guard: null,
      to: VESSEL_STATES.EMPTY
    }),
    Object.freeze({
      from: '*',
      event: VESSEL_EVENTS.RESET,
      guard: null,
      to: VESSEL_STATES.EMPTY
    })
  ]);

  const VESSEL_GUARDS = Object.freeze({
    hasValidIngredient: function (ctx) {
      return Boolean(ctx && typeof ctx.ingredientId === 'string' && ctx.ingredientId.length > 0);
    },
    droppedInsideSeatZone: function (ctx) {
      return Boolean(ctx && typeof ctx.distToSeat === 'number' && ctx.distToSeat <= ctx.seatRadius);
    },
    droppedOutsideSeatAndVesselZone: function (ctx) {
      return Boolean(
        ctx &&
        typeof ctx.distToSeat === 'number' &&
        typeof ctx.distToVessel === 'number' &&
        ctx.distToSeat > ctx.seatRadius &&
        ctx.distToVessel > ctx.vesselRestRadius
      );
    },
    messAtMaximum: function (ctx) {
      return Boolean(ctx && ctx.messCount >= 16);
    }
  });

  // -------------------------------------------------------------------------
  // 4. Customer Seat FSM Table
  // -------------------------------------------------------------------------
  const SEAT_STATES = Object.freeze({
    VACANT: 'VACANT',
    ENTERING: 'ENTERING',
    WAITING_NORMAL: 'WAITING_NORMAL',
    WAITING_CLAPPING_BONUS: 'WAITING_CLAPPING_BONUS',
    REACTING_EARNEST: 'REACTING_EARNEST',
    REACTING_RUNAWAY: 'REACTING_RUNAWAY',
    LEAVING: 'LEAVING'
  });

  const SEAT_EVENTS = Object.freeze({
    SPAWN_GUEST: 'SPAWN_GUEST',
    ARRIVE_AT_SEAT: 'ARRIVE_AT_SEAT',
    ACTIVATE_FLORAL_AURA: 'ACTIVATE_FLORAL_AURA',
    RECEIVE_EARNEST_DISH: 'RECEIVE_EARNEST_DISH',
    RECEIVE_RUNAWAY_DISH: 'RECEIVE_RUNAWAY_DISH',
    FINISH_REACTION: 'FINISH_REACTION',
    EXIT_COMPLETE: 'EXIT_COMPLETE',
    PARTY_STAY_SEATED: 'PARTY_STAY_SEATED',
    RESET: 'RESET'
  });

  const SEAT_TRANSITION_TABLE = Object.freeze([
    Object.freeze({ from: SEAT_STATES.VACANT, event: SEAT_EVENTS.SPAWN_GUEST, guard: null, to: SEAT_STATES.ENTERING }),
    Object.freeze({ from: SEAT_STATES.ENTERING, event: SEAT_EVENTS.ARRIVE_AT_SEAT, guard: 'floralAuraInactive', to: SEAT_STATES.WAITING_NORMAL }),
    Object.freeze({ from: SEAT_STATES.ENTERING, event: SEAT_EVENTS.ARRIVE_AT_SEAT, guard: 'floralAuraActive', to: SEAT_STATES.WAITING_CLAPPING_BONUS }),
    Object.freeze({ from: SEAT_STATES.WAITING_NORMAL, event: SEAT_EVENTS.ACTIVATE_FLORAL_AURA, guard: 'floralAuraActive', to: SEAT_STATES.WAITING_CLAPPING_BONUS }),
    Object.freeze({ from: SEAT_STATES.WAITING_NORMAL, event: SEAT_EVENTS.RECEIVE_EARNEST_DISH, guard: null, to: SEAT_STATES.REACTING_EARNEST }),
    Object.freeze({ from: SEAT_STATES.WAITING_CLAPPING_BONUS, event: SEAT_EVENTS.RECEIVE_EARNEST_DISH, guard: null, to: SEAT_STATES.REACTING_EARNEST }),
    Object.freeze({ from: SEAT_STATES.WAITING_NORMAL, event: SEAT_EVENTS.RECEIVE_RUNAWAY_DISH, guard: null, to: SEAT_STATES.REACTING_RUNAWAY }),
    Object.freeze({ from: SEAT_STATES.WAITING_CLAPPING_BONUS, event: SEAT_EVENTS.RECEIVE_RUNAWAY_DISH, guard: null, to: SEAT_STATES.REACTING_RUNAWAY }),
    Object.freeze({ from: SEAT_STATES.REACTING_EARNEST, event: SEAT_EVENTS.FINISH_REACTION, guard: null, to: SEAT_STATES.LEAVING }),
    Object.freeze({ from: SEAT_STATES.REACTING_RUNAWAY, event: SEAT_EVENTS.FINISH_REACTION, guard: null, to: SEAT_STATES.LEAVING }),
    Object.freeze({ from: SEAT_STATES.REACTING_EARNEST, event: SEAT_EVENTS.PARTY_STAY_SEATED, guard: null, to: SEAT_STATES.LEAVING }),
    Object.freeze({ from: SEAT_STATES.REACTING_RUNAWAY, event: SEAT_EVENTS.PARTY_STAY_SEATED, guard: null, to: SEAT_STATES.LEAVING }),
    Object.freeze({ from: SEAT_STATES.LEAVING, event: SEAT_EVENTS.EXIT_COMPLETE, guard: null, to: SEAT_STATES.VACANT }),
    Object.freeze({ from: '*', event: SEAT_EVENTS.RESET, guard: null, to: SEAT_STATES.VACANT })
  ]);

  const SEAT_GUARDS = Object.freeze({
    floralAuraActive: function (ctx) { return Boolean(ctx && ctx.flowerCount >= 6); },
    floralAuraInactive: function (ctx) { return !ctx || ctx.flowerCount < 6; }
  });

  // -------------------------------------------------------------------------
  // 5. Kitchen Environment Propagation FSMs (Cross-Entity Chains)
  //    Chain A: Card Board (0..6) -> Wacky Crate Supercharge
  //    Chain B: Kitchen Mess (0..16) -> Pot Boilover Rainbow Contamination
  //    Chain C: Planter Flowers (0..12) -> Waiting Guests Clapping Bonus
  // -------------------------------------------------------------------------
  const ENV_CHAIN_TABLE = Object.freeze([
    Object.freeze({
      chainId: 'CHAIN_CARD_TO_CRATE_SUPERCHARGE',
      sourceKey: 'pinnedCardCount',
      threshold: 3,
      inactiveState: 'CRATES_STANDARD',
      activeState: 'CRATES_SUPERCHARGED'
    }),
    Object.freeze({
      chainId: 'CHAIN_MESS_TO_POT_BOILOVER',
      sourceKey: 'activeMessCount',
      threshold: 10,
      inactiveState: 'STOVE_CALM',
      activeState: 'STOVE_RAINBOW_BOILOVER'
    }),
    Object.freeze({
      chainId: 'CHAIN_FLOWER_TO_GUEST_HARMONY',
      sourceKey: 'flowerCount',
      threshold: 6,
      inactiveState: 'AMBIENCE_NORMAL',
      activeState: 'AMBIENCE_FLORAL_HARMONY'
    })
  ]);

  // -------------------------------------------------------------------------
  // 6. Pure Transition Engine (Zero hidden side effects, strict table check)
  // -------------------------------------------------------------------------
  function stepTableFSM(table, guards, currentState, event, context) {
    let matchedRule = null;
    let failedGuardName = null;

    for (let i = 0; i < table.length; i++) {
      const row = table[i];
      if ((row.from === currentState || row.from === '*') && row.event === event) {
        if (!row.guard) {
          matchedRule = row;
          break;
        }
        const guardFn = guards[row.guard];
        if (typeof guardFn === 'function' && guardFn(context)) {
          matchedRule = row;
          break;
        } else {
          failedGuardName = row.guard;
        }
      }
    }

    if (!matchedRule) {
      if (failedGuardName) {
        return Err('GUARD_REJECTED', {
          from: currentState,
          event: event,
          guard: failedGuardName
        });
      }
      return Err('ILLEGAL_TRANSITION', {
        from: currentState,
        event: event
      });
    }

    return Ok(Object.freeze({
      previous: currentState,
      next: matchedRule.to,
      event: event
    }));
  }

  function createMachine(initialState, table, guards) {
    let state = initialState;
    return Object.freeze({
      getState: function () { return state; },
      can: function (event, context) {
        return stepTableFSM(table, guards, state, event, context).ok;
      },
      dispatch: function (event, context) {
        const res = stepTableFSM(table, guards, state, event, context);
        if (res.ok) {
          state = res.value.next;
        }
        return res;
      }
    });
  }

  // -------------------------------------------------------------------------
  // 7. Declarative Serve / Drop Evaluator (Evaluates actual pointer coordinates
  //    & vessel load into mutually exclusive terminal action states)
  // -------------------------------------------------------------------------
  const REACHED_ACTION_STATES = Object.freeze({
    SERVE_SUCCESS_EARNEST: 'SERVE_SUCCESS_EARNEST',
    SERVE_SUCCESS_RUNAWAY: 'SERVE_SUCCESS_RUNAWAY',
    SERVE_FAIL_COUNTER_SPILL: 'SERVE_FAIL_COUNTER_SPILL',
    VESSEL_FAIL_FOAM_OVERFLOW: 'VESSEL_FAIL_FOAM_OVERFLOW',
    VESSEL_PREP_UPDATED: 'VESSEL_PREP_UPDATED'
  });

  function evaluateEditorialChains(metrics) {
    const out = {};
    for (let i = 0; i < ENV_CHAIN_TABLE.length; i++) {
      const rule = ENV_CHAIN_TABLE[i];
      const val = Number(metrics[rule.sourceKey] || 0);
      out[rule.chainId] = val >= rule.threshold ? rule.activeState : rule.inactiveState;
    }
    return Object.freeze(out);
  }

  const FSMModule = Object.freeze({
    Ok: Ok,
    Err: Err,
    GAME_STATES: GAME_STATES,
    GAME_EVENTS: GAME_EVENTS,
    GAME_PHASE_TABLE: GAME_PHASE_TABLE,
    GAME_PHASE_GUARDS: GAME_PHASE_GUARDS,
    VESSEL_STATES: VESSEL_STATES,
    VESSEL_EVENTS: VESSEL_EVENTS,
    VESSEL_TRANSITION_TABLE: VESSEL_TRANSITION_TABLE,
    VESSEL_GUARDS: VESSEL_GUARDS,
    SEAT_STATES: SEAT_STATES,
    SEAT_EVENTS: SEAT_EVENTS,
    SEAT_TRANSITION_TABLE: SEAT_TRANSITION_TABLE,
    SEAT_GUARDS: SEAT_GUARDS,
    ENV_CHAIN_TABLE: ENV_CHAIN_TABLE,
    REACHED_ACTION_STATES: REACHED_ACTION_STATES,
    stepTableFSM: stepTableFSM,
    createMachine: createMachine,
    evaluateEditorialChains: evaluateEditorialChains
  });

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = FSMModule;
  }
  root.HentekoFSM = FSMModule;
})(typeof window !== 'undefined' ? window : globalThis);
