import { create } from 'qrcode'
import { useMemo } from 'react'
import type { ColorValue } from 'react-native'
import Svg, { Circle, G, Rect, Text } from 'react-native-svg'
import { fonts } from '@/lib/theme'

/**
 * A Ren code drawn as round dots with rounded corner eyes and a Ren coin in the middle (the pass on
 * You). High error correction, so the coin covering the middle still scans. The same drawing as
 * the web's PassCode (apps/web components/wallet/ui.tsx).
 */
export function PassCode({
  value,
  size,
  ink,
  coin,
}: {
  value: string
  size: number
  /** The dots and eyes. */
  ink: ColorValue
  /** The coin in the middle. */
  coin: ColorValue
}) {
  const drawing = useMemo(() => {
    const code = create(value, { errorCorrectionLevel: 'Q' })
    const n = code.modules.size
    const eyes: [number, number][] = [
      [0, 0],
      [n - 7, 0],
      [0, n - 7],
    ]
    const inEye = (x: number, y: number) =>
      eyes.some(([ex, ey]) => x >= ex && x < ex + 7 && y >= ey && y < ey + 7)
    const half = Math.round(n * 0.14)
    const inCoin = (x: number, y: number) =>
      Math.abs(x + 0.5 - n / 2) < half && Math.abs(y + 0.5 - n / 2) < half
    const dots: [number, number][] = []
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++)
        if (code.modules.get(x, y) && !inEye(x, y) && !inCoin(x, y)) dots.push([x, y])
    return { n, eyes, half, dots }
  }, [value])
  const { n, eyes, half, dots } = drawing
  const cell = size / n
  return (
    <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
      <G fill={ink}>
        {dots.map(([x, y]) => (
          <Circle key={`${x}.${y}`} cx={(x + 0.5) * cell} cy={(y + 0.5) * cell} r={cell * 0.42} />
        ))}
      </G>
      {eyes.map(([ex, ey]) => (
        <G key={`${ex}.${ey}`}>
          <Rect
            x={(ex + 0.5) * cell}
            y={(ey + 0.5) * cell}
            width={cell * 6}
            height={cell * 6}
            rx={cell * 2}
            fill="none"
            stroke={ink}
            strokeWidth={cell}
          />
          <Rect
            x={(ex + 2) * cell}
            y={(ey + 2) * cell}
            width={cell * 3}
            height={cell * 3}
            rx={cell}
            fill={ink}
          />
        </G>
      ))}
      <Circle cx={size / 2} cy={size / 2} r={cell * (half - 0.6)} fill={coin} />
      <Text
        x={size / 2}
        y={size / 2 + cell * half * 0.4}
        textAnchor="middle"
        fontFamily={fonts.bold}
        fontSize={cell * half * 1.1}
        fill={ink}
      >
        R
      </Text>
    </Svg>
  )
}
