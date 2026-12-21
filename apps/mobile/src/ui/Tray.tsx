import type { ReactNode } from 'react'
import { Modal, Pressable, StyleSheet, View } from 'react-native'
import Animated, { Easing, SlideInDown } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { colors } from '@/lib/theme'

/**
 * A tray over the screen: a floating panel that rises from the bottom, the screen dimmed behind.
 * Tapping the dimmed screen, or the system back gesture, closes it.
 */
export function Tray({
  open,
  onClose,
  children,
}: {
  open: boolean
  onClose: () => void
  children: ReactNode
}) {
  const insets = useSafeAreaInsets()
  return (
    <Modal visible={open} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable accessibilityLabel="Close" style={styles.scrim} onPress={onClose} />
      <View
        pointerEvents="box-none"
        style={[styles.wrap, { paddingBottom: Math.max(insets.bottom, 10) }]}
      >
        <Animated.View
          entering={SlideInDown.duration(380).easing(Easing.bezier(0.32, 0.72, 0, 1))}
          style={styles.tray}
        >
          {children}
        </Animated.View>
      </View>
    </Modal>
  )
}

const styles = StyleSheet.create({
  scrim: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.62)' },
  wrap: { ...StyleSheet.absoluteFillObject, justifyContent: 'flex-end', paddingHorizontal: 10 },
  tray: {
    padding: 22,
    borderRadius: 36,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.06)',
    backgroundColor: colors.surface,
  },
})
