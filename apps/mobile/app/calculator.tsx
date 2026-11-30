import { useReducer } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Text, Screen } from '@/src/components/ui';
import { AnimatedPressable } from '@/src/components/AnimatedPressable';
import { colors, radius, spacing } from '@/src/lib/theme';
import {
  INITIAL_STATE,
  backspace,
  chooseOperator,
  clearAll,
  evaluate,
  formatDisplay,
  inputDecimal,
  inputDigit,
  inputPercent,
  toggleSign,
  type CalculatorState,
  type Operator,
} from '@/src/lib/calculatorEngine';

type Action =
  | { type: 'digit'; digit: string }
  | { type: 'decimal' }
  | { type: 'operator'; operator: Operator }
  | { type: 'equals' }
  | { type: 'percent' }
  | { type: 'toggleSign' }
  | { type: 'clear' }
  | { type: 'backspace' };

function reducer(state: CalculatorState, action: Action): CalculatorState {
  switch (action.type) {
    case 'digit':
      return inputDigit(state, action.digit);
    case 'decimal':
      return inputDecimal(state);
    case 'operator':
      return chooseOperator(state, action.operator);
    case 'equals':
      return evaluate(state);
    case 'percent':
      return inputPercent(state);
    case 'toggleSign':
      return toggleSign(state);
    case 'clear':
      return clearAll();
    case 'backspace':
      return backspace(state);
  }
}

export default function CalculatorScreen() {
  const router = useRouter();
  const [state, dispatch] = useReducer(reducer, INITIAL_STATE);

  return (
    <Screen>
      <View style={styles.header}>
        <AnimatedPressable onPress={() => router.back()}>
          <Ionicons name="arrow-back" size={22} color={colors.text} />
        </AnimatedPressable>
        <Text variant="h2">Calculator</Text>
        <View style={styles.spacer} />
      </View>

      <View style={styles.display}>
        <Text variant="caption" color={colors.textMuted}>
          {state.operator ? `${state.previousValue ?? ''} ${state.operator}` : ' '}
        </Text>
        <Text variant="hero" numberOfLines={1} adjustsFontSizeToFit>
          {formatDisplay(state.display)}
        </Text>
      </View>

      <View style={styles.grid}>
        <Key label="C" tone="function" onPress={() => dispatch({ type: 'clear' })} />
        <Key label="+/−" tone="function" onPress={() => dispatch({ type: 'toggleSign' })} />
        <Key label="%" tone="function" onPress={() => dispatch({ type: 'percent' })} />
        <Key label="÷" tone="operator" active={state.operator === '÷'} onPress={() => dispatch({ type: 'operator', operator: '÷' })} />

        <Key label="7" onPress={() => dispatch({ type: 'digit', digit: '7' })} />
        <Key label="8" onPress={() => dispatch({ type: 'digit', digit: '8' })} />
        <Key label="9" onPress={() => dispatch({ type: 'digit', digit: '9' })} />
        <Key label="×" tone="operator" active={state.operator === '×'} onPress={() => dispatch({ type: 'operator', operator: '×' })} />

        <Key label="4" onPress={() => dispatch({ type: 'digit', digit: '4' })} />
        <Key label="5" onPress={() => dispatch({ type: 'digit', digit: '5' })} />
        <Key label="6" onPress={() => dispatch({ type: 'digit', digit: '6' })} />
        <Key label="−" tone="operator" active={state.operator === '−'} onPress={() => dispatch({ type: 'operator', operator: '−' })} />

        <Key label="1" onPress={() => dispatch({ type: 'digit', digit: '1' })} />
        <Key label="2" onPress={() => dispatch({ type: 'digit', digit: '2' })} />
        <Key label="3" onPress={() => dispatch({ type: 'digit', digit: '3' })} />
        <Key label="+" tone="operator" active={state.operator === '+'} onPress={() => dispatch({ type: 'operator', operator: '+' })} />

        <Key label="0" wide onPress={() => dispatch({ type: 'digit', digit: '0' })} />
        <Key label="." onPress={() => dispatch({ type: 'decimal' })} />
        <Key label="=" tone="equals" onPress={() => dispatch({ type: 'equals' })} />
      </View>

      <AnimatedPressable onPress={() => dispatch({ type: 'backspace' })} style={styles.backspace}>
        <Ionicons name="backspace-outline" size={22} color={colors.textSecondary} />
        <Text variant="caption" color={colors.textSecondary}>
          Backspace
        </Text>
      </AnimatedPressable>
    </Screen>
  );
}

function Key({
  label,
  onPress,
  tone = 'digit',
  active,
  wide,
}: {
  label: string;
  onPress: () => void;
  tone?: 'digit' | 'function' | 'operator' | 'equals';
  active?: boolean;
  wide?: boolean;
}) {
  const bg =
    tone === 'equals'
      ? colors.iris
      : tone === 'operator'
        ? active
          ? colors.iris
          : colors.apricotSoft
        : tone === 'function'
          ? colors.surfaceMuted
          : colors.surface;
  const fg = tone === 'equals' || (tone === 'operator' && active) ? '#FFF' : colors.text;
  return (
    <Pressable onPress={onPress} style={[styles.key, wide && styles.keyWide, { backgroundColor: bg }]}>
      <Text variant="h2" color={fg}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: spacing.lg,
    marginBottom: spacing.lg,
  },
  spacer: { width: 22 },
  display: {
    minHeight: 96,
    justifyContent: 'flex-end',
    alignItems: 'flex-end',
    paddingHorizontal: spacing.sm,
    marginBottom: spacing.lg,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  key: {
    width: '23%',
    aspectRatio: 1,
    borderRadius: radius.lg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  keyWide: {
    width: '47.5%',
    aspectRatio: 2.1,
  },
  backspace: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    marginTop: spacing.lg,
  },
});
