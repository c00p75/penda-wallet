import { describe, expect, it } from 'vitest';
import {
  INITIAL_STATE,
  chooseOperator,
  evaluate,
  inputDigit,
  type CalculatorState,
} from './calculatorEngine';

function type(state: CalculatorState, keys: string): CalculatorState {
  for (const key of keys) state = inputDigit(state, key);
  return state;
}

describe('calculatorEngine', () => {
  it('adds two numbers', () => {
    const afterPlus = chooseOperator(type(INITIAL_STATE, '12'), '+');
    const result = evaluate(type(afterPlus, '8'));
    expect(result.display).toBe('20');
  });

  it('starts a fresh number after an operator', () => {
    const afterPlus = chooseOperator(type(INITIAL_STATE, '5'), '+');
    expect(inputDigit(afterPlus, '3').display).toBe('3');
  });
});
