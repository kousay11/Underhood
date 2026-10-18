// Headline reveal: words rise into place one after another.
import { useMemo } from 'react';
import { Text, View, type TextStyle } from 'react-native';
import Animated, { FadeInDown, useReducedMotion } from 'react-native-reanimated';

import { EASE_OUT } from '../../theme';

function Word({ w, i, style, delay }: { w: string; i: number; style: TextStyle | TextStyle[]; delay: number }) {
  const entering = useMemo(() => FadeInDown.duration(420).delay(delay + i * 45).easing(EASE_OUT), [delay, i]);
  return <Animated.Text entering={entering} style={style}>{w} </Animated.Text>;
}

export function Reveal({ text, style, delay = 0, maxAnimated = 24 }: { text: string; style: TextStyle | TextStyle[]; delay?: number; maxAnimated?: number }) {
  const reduced = useReducedMotion();
  const words = text.split(/\s+/).filter(Boolean);
  if (reduced) return <Text style={style}>{text}</Text>;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap' }} accessible accessibilityLabel={text}>
      {words.slice(0, maxAnimated).map((w, i) => <Word key={i} w={w} i={i} style={style} delay={delay} />)}
      {words.length > maxAnimated ? <Text style={style}>{words.slice(maxAnimated).join(' ')}</Text> : null}
    </View>
  );
}
