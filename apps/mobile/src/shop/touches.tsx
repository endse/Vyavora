import { drawing, type DrawingName } from '@vyavora/contracts';
import { useEffect, useRef, type ReactElement } from 'react';
import { Animated, Easing } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { palette } from '../theme';
import { buzz, isStill } from './motion';

const MovingPath = Animated.createAnimatedComponent(Path);
/** A little longer than the tick itself. */
const TICK = 15;

/** A tick that draws itself when something was saved, with a light buzz. */
export function Tick({ color, size = 24 }: { color: string; size?: number }): ReactElement {
  const left = useRef(new Animated.Value(isStill() ? 0 : TICK)).current;
  useEffect(() => {
    buzz();
    // Set in case the phone was told to stop moving since.
    const draw = Animated.timing(left, { toValue: 0, delay: 120, duration: isStill() ? 0 : 420, easing: Easing.out(Easing.quad), useNativeDriver: false });
    draw.start();
    return () => draw.stop();
  }, [left]);
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeLinecap="round" strokeLinejoin="round">
      <Circle cx={12} cy={12} r={10.5} strokeWidth={1.8} opacity={0.35} />
      <MovingPath d="M7 12.5l3.5 3.5L17 9" strokeWidth={2.6} strokeDasharray={[TICK, TICK]} strokeDashoffset={left} />
    </Svg>
  );
}

/** A small picture for an empty screen. */
export function Drawing({ name }: { name: DrawingName }): ReactElement {
  const fills = { lime: palette.limeFill, pale: palette.limeSoft, page: palette.surface };
  return (
    <Svg width={120} height={88} viewBox="0 0 120 88" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round">
      {drawing(name).map(({ d, fill, onLime }) => <Path key={d} d={d} fill={fill ? fills[fill] : 'none'} stroke={onLime ? palette.limeInk : palette.muted} />)}
    </Svg>
  );
}
