// The agent graph, live: Intake → Vision ‖ Audio → Manuals → Safety → Writer.
// Edges into a running node carry marching dashes and glowing data packets; an edge draws itself in full once its
// target finishes. Running nodes spin a gradient ring and send out halos; finished nodes fill with colour, pop, fire
// a one-off shockwave and get a check badge; skipped nodes shrink and grey out.
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  cancelAnimation, Easing, FadeIn, useAnimatedProps, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay,
  withRepeat, withTiming, ZoomIn,
} from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';

import { AGENT, NODES, type NodeId, type NodeState } from '../../lib/agents';
import { colors, CSS_EASE_OUT, CSS_POP, EASE_OUT, fonts } from '../../theme';
import { Ring } from '../fx/Ring';

const AnimatedPath = Animated.createAnimatedComponent(Path);

const S = 44;          // node diameter
const TOP = 30;
const MID = 92;
const BOT = 154;
export const GRAPH_HEIGHT = 214;

type Pt = { x: number; y: number };
const EDGES: [NodeId, NodeId][] = [
  ['intake', 'vision'], ['intake', 'audio'], ['vision', 'diagnostic'], ['audio', 'diagnostic'],
  ['diagnostic', 'critic'], ['critic', 'writer'],
];

function positions(w: number): Record<NodeId, Pt> {
  const col = (i: number) => w * (0.11 + 0.195 * i);
  return {
    intake: { x: col(0), y: MID }, vision: { x: col(1), y: TOP }, audio: { x: col(1), y: BOT },
    diagnostic: { x: col(2), y: MID }, critic: { x: col(3), y: MID }, writer: { x: col(4), y: MID },
  };
}

function cubic(t: number, a: number, b: number, c: number, d: number) {
  'worklet';
  const u = 1 - t;
  return u * u * u * a + 3 * u * u * t * b + 3 * u * t * t * c + t * t * t * d;
}

function controls(a: Pt, b: Pt): [Pt, Pt] {
  const dx = b.x - a.x;
  return [{ x: a.x + dx * 0.55, y: a.y }, { x: b.x - dx * 0.55, y: b.y }];
}

function length(a: Pt, c1: Pt, c2: Pt, b: Pt) {
  let L = 0;
  let px = a.x;
  let py = a.y;
  for (let i = 1; i <= 24; i++) {
    const t = i / 24;
    const x = cubic(t, a.x, c1.x, c2.x, b.x);
    const y = cubic(t, a.y, c1.y, c2.y, b.y);
    L += Math.hypot(x - px, y - py);
    px = x;
    py = y;
  }
  return L;
}

type EdgeState = 'idle' | 'flow' | 'done';

function Edge({ a, b, state, color }: { a: Pt; b: Pt; state: EdgeState; color: string }) {
  const reduced = useReducedMotion();
  const [c1, c2] = controls(a, b);
  const d = `M ${a.x} ${a.y} C ${c1.x} ${c1.y} ${c2.x} ${c2.y} ${b.x} ${b.y}`;
  const L = useMemo(() => length(a, c1, c2, b), [a, b, c1, c2]);
  const drawn = useSharedValue(0);
  const ants = useSharedValue(0);
  useEffect(() => {
    drawn.set(withTiming(state === 'done' ? 1 : 0, { duration: state === 'done' ? 750 : 200, easing: EASE_OUT }));
  }, [state, drawn]);
  useEffect(() => {
    if (state === 'flow' && !reduced) ants.set(withRepeat(withTiming(-24, { duration: 650, easing: Easing.linear }), -1, false));
    else { cancelAnimation(ants); ants.set(0); }
  }, [state, reduced, ants]);
  const drawnProps = useAnimatedProps(() => ({ strokeDashoffset: L * (1 - drawn.get()) }));
  const antProps = useAnimatedProps(() => ({ strokeDashoffset: ants.get() }));
  return (
    <>
      <Path d={d} stroke="rgba(255,255,255,0.09)" strokeWidth={2} fill="none" />
      {state === 'flow' ? (
        <AnimatedPath d={d} stroke={color} strokeOpacity={0.75} strokeWidth={2} strokeDasharray="4 8" strokeLinecap="round"
                      fill="none" animatedProps={antProps} />
      ) : null}
      {/* soft glow under the drawn line, then the line itself */}
      <AnimatedPath d={d} stroke={color} strokeOpacity={0.22} strokeWidth={8} strokeLinecap="round" fill="none"
                    strokeDasharray={`${L} ${L}`} animatedProps={drawnProps} />
      <AnimatedPath d={d} stroke={color} strokeWidth={2.5} strokeLinecap="round" fill="none"
                    strokeDasharray={`${L} ${L}`} animatedProps={drawnProps} />
    </>
  );
}

/** A glowing dot travelling along an edge, fading in and out at its ends. */
function Packet({ a, b, color, delay }: { a: Pt; b: Pt; color: string; delay: number }) {
  const [c1, c2] = controls(a, b);
  const t = useSharedValue(0);
  useEffect(() => {
    t.set(withDelay(delay, withRepeat(withTiming(1, { duration: 1150, easing: Easing.inOut(Easing.quad) }), -1, false)));
    return () => cancelAnimation(t);
  }, [delay, t]);
  const style = useAnimatedStyle(() => {
    const u = t.get();
    return {
      opacity: Math.sin(Math.PI * u),
      transform: [{ translateX: cubic(u, a.x, c1.x, c2.x, b.x) - 4 }, { translateY: cubic(u, a.y, c1.y, c2.y, b.y) - 4 },
                  { scale: 0.7 + 0.5 * Math.sin(Math.PI * u) }],
    };
  });
  return (
    <Animated.View pointerEvents="none"
                   style={[styles.packet, { backgroundColor: color, boxShadow: `0 0 10px 2px ${color}` }, style]} />
  );
}

function Node({ id, p, state, label, hint }: { id: NodeId; p: Pt; state: NodeState; label: string; hint?: string }) {
  const reduced = useReducedMotion();
  const { icon, color } = AGENT[id];
  const on = state === 'done';
  const scale = { pending: 0.86, active: 1.08, done: 1, skipped: 0.78, error: 1 }[state];
  const ring = state === 'error' ? colors.red : on || state === 'active' ? color : colors.border;
  return (
    <View pointerEvents="none" style={[styles.node, { left: p.x - 42, top: p.y - S / 2 }]}>
      <View style={styles.nodeCore}>
        {state === 'active' && !reduced ? [0, 1].map((k) => (
          <Animated.View key={k} style={[styles.halo, { borderColor: color,
            animationName: { from: { transform: [{ scale: 1 }], opacity: 0.6 }, to: { transform: [{ scale: 2.1 }], opacity: 0 } },
            animationDuration: 1600, animationDelay: k * 800, animationIterationCount: 'infinite', animationTimingFunction: 'ease-out' }]} />
        )) : null}
        {on && !reduced ? (
          <Animated.View style={[styles.halo, { borderColor: color, borderWidth: 3,
            animationName: { from: { transform: [{ scale: 0.9 }], opacity: 0.9 }, to: { transform: [{ scale: 2.4 }], opacity: 0 } },
            animationDuration: 700, animationFillMode: 'forwards', animationTimingFunction: 'ease-out' }]} />
        ) : null}
        {state === 'active' ? (
          <Animated.View entering={FadeIn.duration(200)} style={styles.spinner}>
            <Ring size={S + 14} stroke={2.5} colorsFrom={[color, 'rgba(0,0,0,0)']} track="rgba(0,0,0,0)" />
          </Animated.View>
        ) : null}
        <Animated.View style={[styles.circle, {
          borderColor: ring, borderStyle: state === 'skipped' ? 'dashed' : 'solid',
          backgroundColor: state === 'active' ? `${color}26` : state === 'error' ? 'rgba(255,59,92,0.18)' : 'rgba(255,255,255,0.04)',
          boxShadow: on ? `0 0 22px ${color}aa` : state === 'active' ? `0 0 16px ${color}66` : 'none',
          opacity: state === 'skipped' ? 0.5 : 1,
          transform: [{ scale }],
          transitionProperty: ['transform', 'backgroundColor', 'borderColor', 'opacity'], transitionDuration: 420,
          transitionTimingFunction: CSS_POP,
        }]}>
          {on ? (
            <Animated.View entering={FadeIn.duration(300)} style={StyleSheet.absoluteFill}>
              <LinearGradient colors={[color, `${color}99`]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
            </Animated.View>
          ) : null}
          <Animated.View key={on ? 'on' : 'off'} entering={ZoomIn.duration(260)}>
            <MaterialCommunityIcons name={icon} size={20}
                                    color={on ? colors.bg0 : state === 'active' ? color : state === 'error' ? colors.red : colors.textMute} />
          </Animated.View>
        </Animated.View>
        {on || state === 'skipped' || state === 'error' ? (
          <Animated.View key={state} entering={ZoomIn.springify().damping(11)}
                         style={[styles.badge, { backgroundColor: on ? colors.green : state === 'error' ? colors.red : colors.textMute }]}>
            <MaterialCommunityIcons name={on ? 'check-bold' : state === 'error' ? 'exclamation-thick' : 'minus-thick'} size={10} color={colors.bg0} />
          </Animated.View>
        ) : null}
      </View>
      <Animated.Text numberOfLines={1} style={[styles.label, {
        color: state === 'active' ? color : on ? colors.text : colors.textMute,
        transitionProperty: 'color', transitionDuration: 300, transitionTimingFunction: CSS_EASE_OUT }]}>
        {label}
      </Animated.Text>
      {hint ? (
        <Animated.Text key={hint} entering={FadeIn.duration(300)} numberOfLines={1} style={[styles.hint, { color }]}>{hint}</Animated.Text>
      ) : null}
    </View>
  );
}

export function PipelineGraph({ states, labels, hints }: {
  states: Record<NodeId, NodeState>; labels: Record<string, string>; hints?: Partial<Record<NodeId, string>>;
}) {
  const reduced = useReducedMotion();
  const [w, setW] = useState(0);
  const pos = useMemo(() => positions(w), [w]);
  return (
    <View onLayout={(e) => setW(e.nativeEvent.layout.width)} style={{ height: GRAPH_HEIGHT }}>
      {w > 0 ? (
        <>
          <Svg width={w} height={GRAPH_HEIGHT} style={StyleSheet.absoluteFill}>
            {EDGES.map(([a, b]) => {
              const sa = states[a];
              const sb = states[b];
              // a skipped agent's edges stay dark: nothing travelled along them
              const st: EdgeState = sa === 'skipped' || sb === 'skipped' ? 'idle'
                : (sb === 'done' || sb === 'error') && sa !== 'pending' ? 'done'
                : sb === 'active' && sa === 'done' ? 'flow' : 'idle';
              return <Edge key={`${a}${b}`} a={pos[a]} b={pos[b]} state={st} color={AGENT[b].color} />;
            })}
          </Svg>
          {!reduced ? EDGES.filter(([a, b]) => states[b] === 'active' && states[a] === 'done').flatMap(([a, b]) =>
            [0, 1].map((k) => <Packet key={`${a}${b}${k}`} a={pos[a]} b={pos[b]} color={AGENT[b].color} delay={k * 560} />),
          ) : null}
          {NODES.map((n) => <Node key={n} id={n} p={pos[n]} state={states[n]} label={labels[n] ?? n} hint={hints?.[n]} />)}
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  node: { position: 'absolute', width: 84, alignItems: 'center' },
  nodeCore: { width: S, height: S, alignItems: 'center', justifyContent: 'center' },
  circle: { width: S, height: S, borderRadius: S / 2, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  halo: { position: 'absolute', width: S, height: S, borderRadius: S / 2, borderWidth: 2 },
  spinner: { position: 'absolute', width: S + 14, height: S + 14, alignItems: 'center', justifyContent: 'center' },
  badge: { position: 'absolute', right: -3, top: -3, width: 17, height: 17, borderRadius: 9, alignItems: 'center', justifyContent: 'center',
           borderWidth: 2, borderColor: colors.bg1 },
  label: { marginTop: 5, fontFamily: fonts.bodySemi, fontSize: 11, lineHeight: 14 },
  hint: { fontFamily: fonts.mono, fontSize: 10, lineHeight: 13 },
  packet: { position: 'absolute', left: 0, top: 0, width: 8, height: 8, borderRadius: 4 },
});
