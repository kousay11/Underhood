// The intake agent needs more: one glowing field per question, then re-send the same photo and recording.
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { FadeInDown, useReducedMotion } from 'react-native-reanimated';

import type { Strings } from '../../lib/i18n';
import type { IconName } from '../../lib/lights';
import type { Question } from '../../lib/types';
import { colors, spacing, type } from '../../theme';
import { GlassCard } from '../fx/GlassCard';
import { GlassInput } from '../fx/GlassInput';
import { NeonButton } from '../fx/NeonButton';

const ICONS: Record<Question['field'], IconName> = {
  make: 'car', model: 'car-info', year: 'calendar-month-outline', mileage: 'counter', input: 'message-text-outline',
};

export function NeedsInfoForm({ questions, busy, onSend, t }: {
  questions: Question[]; busy: boolean; onSend: (answers: Record<string, string>, allowIncomplete: boolean) => void; t: Strings;
}) {
  const reduced = useReducedMotion();
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const canContinue = !questions.some((q) => q.field === 'input');
  return (
    <GlassCard glowColor={colors.amber} strong>
      <View style={styles.head}>
        <Animated.View style={[styles.icon, !reduced && {
          animationName: { from: { transform: [{ translateY: -3 }, { rotate: '-6deg' }] }, to: { transform: [{ translateY: 3 }, { rotate: '6deg' }] } },
          animationDuration: 1100, animationIterationCount: 'infinite', animationDirection: 'alternate', animationTimingFunction: 'ease-in-out' }]}>
          <MaterialCommunityIcons name="chat-question-outline" size={26} color={colors.amber} />
        </Animated.View>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={type.heading}>{t.needsInfo}</Text>
          <Text style={type.small}>{t.needsInfoHint}</Text>
        </View>
      </View>
      {questions.map((q, i) => (
        <Animated.View key={q.field} entering={FadeInDown.delay(150 + i * 90).duration(380)}>
          <GlassInput
            label={`${q.text}${q.required ? ' *' : ''}`}
            icon={ICONS[q.field]}
            accent={colors.amber}
            multiline={q.field === 'input'}
            keyboardType={q.field === 'year' || q.field === 'mileage' ? 'number-pad' : 'default'}
            value={answers[q.field] ?? ''}
            onChangeText={(s) => setAnswers((a) => ({ ...a, [q.field]: s }))}
          />
        </Animated.View>
      ))}
      <Animated.View entering={FadeInDown.delay(200 + questions.length * 90).duration(380)} style={{ gap: spacing.sm, marginTop: spacing.xs }}>
        <NeonButton label={t.resubmit} icon="send" loading={busy} onPress={() => onSend(answers, false)} />
        {canContinue ? <NeonButton label={t.continueAnyway} variant="ghost" size="md" disabled={busy} onPress={() => onSend(answers, true)} /> : null}
      </Animated.View>
    </GlassCard>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: spacing.s12 },
  icon: { width: 50, height: 50, borderRadius: 25, alignItems: 'center', justifyContent: 'center',
          backgroundColor: 'rgba(255,181,71,0.12)', borderWidth: 1, borderColor: 'rgba(255,181,71,0.4)' },
});
