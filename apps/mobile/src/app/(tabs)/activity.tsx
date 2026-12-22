import * as Haptics from 'expo-haptics'
import { useMemo, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import type { SpendingCategory } from '@/lib/api'
import { categoryInfo, useSpendingCategories } from '@/lib/categories'
import { formatUsd } from '@/lib/money'
import { colors } from '@/lib/theme'
import { type Entry, useWallet } from '@/lib/wallet'
import { AddBadge, Avatar, Reni, ShopBadge } from '@/ui/art'
import { dockClearance } from '@/ui/Dock'
import { EntryRow } from '@/ui/EntryRow'
import { Icon } from '@/ui/Icon'
import { Txt } from '@/ui/primitives'

const incoming = (e: Entry) => e.kind === 'received' || e.kind === 'added'
const signed = (e: Entry) => (incoming(e) ? BigInt(e.amount) : -BigInt(e.amount))
const WEEK = ['M', 'T', 'W', 'T', 'F', 'S', 'S']
const GAP = 5
/** Ink on raspberry. */
const ON_RASP = colors.dark

const monthOf = (at: number) => {
  const d = new Date(at)
  return new Date(d.getFullYear(), d.getMonth(), 1).getTime()
}
const addMonths = (start: number, n: number) => {
  const d = new Date(start)
  return new Date(d.getFullYear(), d.getMonth() + n, 1).getTime()
}
const dayKey = (at: number) => new Date(at).getDate()

/** A day's net in a calendar cell: cents under $100, whole dollars to $999, then $1.2k. */
function compact(net: bigint) {
  const n = Math.abs(Number(net)) / 1e6
  const sign = net < 0n ? '−' : '+'
  if (n >= 1000) return `${sign}$${(n / 1000).toFixed(n >= 10_000 ? 0 : 1).replace(/\.0$/, '')}k`
  if (n >= 100) return `${sign}$${Math.round(n)}`
  return `${sign}$${n.toFixed(2)}`
}

function dayTitle(at: number) {
  const d = new Date(at)
  const date = d.toLocaleDateString([], { day: 'numeric', month: 'long' })
  if (d.toDateString() === new Date().toDateString()) return `Today, ${date}`
  if (d.toDateString() === new Date(Date.now() - 86_400_000).toDateString())
    return `Yesterday, ${date}`
  return d.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' })
}

/** The picture of a day: who the biggest payment was with, as the row below would show it. */
function DayBadge({ entry, size }: { entry: Entry; size: number }) {
  if (entry.zone)
    return (
      <View style={[styles.lock, { width: size, height: size, borderRadius: size / 2 }]}>
        <Icon name="lock" size={size * 0.55} color={colors.muted} />
      </View>
    )
  if (entry.kind === 'paid') return <ShopBadge size={size} />
  if (entry.kind === 'added') return <AddBadge size={size} />
  return <Avatar name={entry.name} id={entry.address} size={size} />
}

/**
 * Everything that moved, as a month. Each day of the calendar shows who its biggest payment was
 * with and what the day came to; tap a day for its payments. Where the month's money went sits
 * under that, and picking a kind of spending narrows the whole month to it.
 */
export default function Activity() {
  const { activity } = useWallet()
  const insets = useSafeAreaInsets()
  const { width } = useWindowDimensions()
  const cats = useSpendingCategories(activity)
  const thisMonth = monthOf(Date.now())
  const [month, setMonth] = useState(thisMonth)
  const [picked, setPicked] = useState<number | null>(null)
  const [category, setCategory] = useState<SpendingCategory | null>(null)
  const first = useMemo(
    () => activity.reduce((m, e) => Math.min(m, monthOf(e.at)), thisMonth),
    [activity, thisMonth],
  )
  const next = addMonths(month, 1)

  const inMonth = useMemo(
    () =>
      activity.filter(
        (e) => e.at >= month && e.at < next && (!category || cats.of(e) === category),
      ),
    [activity, month, next, category, cats],
  )

  const totals = useMemo(() => {
    let got = 0n
    let out = 0n
    for (const e of inMonth) {
      if (incoming(e)) got += BigInt(e.amount)
      else out += BigInt(e.amount)
    }
    return { got, out }
  }, [inMonth])

  const days = useMemo(() => {
    const map = new Map<number, { entries: Entry[]; net: bigint; biggest: Entry }>()
    for (const e of inMonth) {
      const k = dayKey(e.at)
      const day = map.get(k)
      if (!day) map.set(k, { entries: [e], net: signed(e), biggest: e })
      else {
        day.entries.push(e)
        day.net += signed(e)
        if (BigInt(e.amount) > BigInt(day.biggest.amount)) day.biggest = e
      }
    }
    return map
  }, [inMonth])

  // Where this month's spending went, by kind, biggest first.
  const where = useMemo(() => {
    const sums = new Map<SpendingCategory, bigint>()
    let unsorted = 0
    for (const e of activity) {
      if (e.at < month || e.at >= next || !cats.spending(e)) continue
      const c = cats.of(e)
      if (!c) {
        unsorted += 1
        continue
      }
      sums.set(c, (sums.get(c) ?? 0n) + BigInt(e.amount))
    }
    const list = [...sums.entries()].sort((a, b) => (b[1] > a[1] ? 1 : b[1] < a[1] ? -1 : 0))
    return { list, total: list.reduce((sum, [, v]) => sum + v, 0n), unsorted }
  }, [activity, cats, month, next])

  const date = new Date(month)
  const length = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate()
  const lead = (date.getDay() + 6) % 7
  const today = month === thisMonth ? new Date().getDate() : null
  const latest = [...days.keys()].reduce((m, d) => Math.max(m, d), 0)
  const selected = picked ?? (latest || today || 1)
  const day = days.get(selected)
  const cell = (width - 40 - GAP * 6) / 7

  const go = (n: number) => {
    void Haptics.selectionAsync()
    setMonth(addMonths(month, n))
    setPicked(null)
  }

  const title = date.toLocaleDateString(
    [],
    date.getFullYear() === new Date().getFullYear()
      ? { month: 'long' }
      : { month: 'long', year: 'numeric' },
  )

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.paper }}
      contentContainerStyle={{
        paddingTop: insets.top + 8,
        paddingHorizontal: 20,
        paddingBottom: dockClearance + insets.bottom,
      }}
    >
      <View style={styles.head}>
        <Txt weight="bold" size={32} style={{ letterSpacing: -1 }} accessibilityRole="header">
          {title}
        </Txt>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <MonthButton
            icon="back"
            label="Month before"
            disabled={month <= first}
            onPress={() => go(-1)}
          />
          <MonthButton
            icon="chevron"
            label="Month after"
            disabled={month >= thisMonth}
            onPress={() => go(1)}
          />
        </View>
      </View>
      <View style={styles.totals}>
        <Txt weight="medium" size={14} color={colors.muted}>
          In{' '}
          <Txt weight="semi" size={14} color={colors.coral}>
            {formatUsd(totals.got)}
          </Txt>
        </Txt>
        <Txt weight="medium" size={14} color={colors.muted}>
          Out{' '}
          <Txt weight="semi" size={14}>
            {formatUsd(totals.out)}
          </Txt>
        </Txt>
      </View>

      {category ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Only ${categoryInfo[category].label.toLowerCase()}. Show all`}
          onPress={() => setCategory(null)}
          style={styles.showing}
        >
          <View style={[styles.dot, { backgroundColor: categoryInfo[category].color }]} />
          <Txt weight="semi" size={14} style={{ flex: 1 }}>
            Only {categoryInfo[category].label.toLowerCase()}
          </Txt>
          <Txt weight="semi" size={14} color={colors.coral}>
            Show all
          </Txt>
        </Pressable>
      ) : null}

      <View style={styles.week}>
        {WEEK.map((d, i) => (
          <Txt
            // biome-ignore lint/suspicious/noArrayIndexKey: the week's letters repeat, their place is the key
            key={i}
            weight="medium"
            size={12}
            color={colors.muted}
            style={{ width: cell, textAlign: 'center' }}
          >
            {d}
          </Txt>
        ))}
      </View>
      <View style={styles.grid}>
        {Array.from({ length: lead }, (_, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: blank cells before the first, nothing else to key by
          <View key={`lead${i}`} style={{ width: cell, height: 62 }} />
        ))}
        {Array.from({ length: length }, (_, i) => {
          const n = i + 1
          const info = days.get(n)
          const on = n === selected
          const future = today !== null && n > today
          const isToday = n === today
          const label = new Date(date.getFullYear(), date.getMonth(), n).toLocaleDateString([], {
            weekday: 'long',
            day: 'numeric',
            month: 'long',
          })
          return (
            <Pressable
              key={n}
              disabled={future}
              accessibilityRole="button"
              accessibilityState={{ selected: on, disabled: future }}
              accessibilityLabel={
                info
                  ? `${label}, ${info.entries.length} ${info.entries.length === 1 ? 'payment' : 'payments'}, ${formatUsd(info.net, { sign: true })}`
                  : `${label}, nothing`
              }
              onPress={() => {
                void Haptics.selectionAsync()
                setPicked(n)
              }}
              style={({ pressed }) => [
                styles.cell,
                { width: cell },
                future && styles.future,
                on && styles.cellOn,
                isToday && !on && styles.today,
                pressed && !on && { opacity: 0.7 },
              ]}
            >
              <Txt
                weight="semi"
                size={13}
                exact
                color={on ? ON_RASP : future ? '#4A4447' : colors.ink}
              >
                {n}
              </Txt>
              {info ? (
                <>
                  <View style={{ marginTop: 3 }}>
                    <DayBadge entry={info.biggest} size={18} />
                  </View>
                  <Txt
                    weight="semi"
                    size={9}
                    exact
                    numberOfLines={1}
                    color={on ? ON_RASP : info.net > 0n ? colors.coral : colors.muted}
                    style={{ marginTop: 2 }}
                  >
                    {compact(info.net)}
                  </Txt>
                </>
              ) : null}
            </Pressable>
          )
        })}
      </View>

      {activity.length === 0 ? (
        <View style={styles.empty}>
          <Reni pose="wave" size={120} />
          <Txt weight="semi" size={20} style={{ marginTop: 8 }}>
            Nothing here yet
          </Txt>
          <Txt size={15} color={colors.muted} style={{ textAlign: 'center', marginTop: 4 }}>
            Pay a shop or send money and it shows up here.
          </Txt>
        </View>
      ) : (
        <View style={{ marginTop: 22 }}>
          <View style={styles.dayHead}>
            <Txt weight="semi" size={15}>
              {dayTitle(new Date(date.getFullYear(), date.getMonth(), selected).getTime())}
            </Txt>
            {day ? (
              <Txt weight="semi" size={15} color={day.net > 0n ? colors.coral : colors.muted}>
                {formatUsd(day.net, { sign: true })}
              </Txt>
            ) : null}
          </View>
          <View style={styles.day}>
            {day ? (
              day.entries.map((e, i) => (
                <View key={e.id} style={i < day.entries.length - 1 && styles.dayRule}>
                  <EntryRow entry={e} />
                </View>
              ))
            ) : (
              <Txt size={14} color={colors.muted} style={{ paddingVertical: 16 }}>
                Nothing moved this day.
              </Txt>
            )}
          </View>
        </View>
      )}

      {where.list.length > 0 ? (
        <View style={styles.where}>
          <View style={styles.whereHead}>
            <Txt weight="semi" size={17}>
              Where it went
            </Txt>
            {where.unsorted ? (
              <Txt size={13} color={colors.muted}>
                Sorting {where.unsorted} more
              </Txt>
            ) : null}
          </View>
          <View style={styles.whereBar}>
            {where.list.map(([c, v]) => (
              <View
                key={c}
                style={{
                  flex: Math.max(Number((v * 1000n) / (where.total || 1n)), 12),
                  backgroundColor: categoryInfo[c].color,
                  borderRadius: 5,
                }}
              />
            ))}
          </View>
          {where.list.map(([c, v]) => {
            const on = category === c
            const pct = Math.round(Number((v * 1000n) / (where.total || 1n)) / 10)
            return (
              <Pressable
                key={c}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                accessibilityLabel={`${categoryInfo[c].label}, ${formatUsd(v)}, ${pct} percent. ${on ? 'Showing only these' : 'Show only these'}`}
                onPress={() => {
                  void Haptics.selectionAsync()
                  setCategory(on ? null : c)
                  setPicked(null)
                }}
                style={({ pressed }) => [
                  styles.whereRow,
                  on && styles.whereRowOn,
                  pressed && { opacity: 0.7 },
                ]}
              >
                <View style={[styles.dot, { backgroundColor: categoryInfo[c].color }]} />
                <Txt weight={on ? 'bold' : 'medium'} size={15} style={{ flex: 1 }}>
                  {categoryInfo[c].label}
                </Txt>
                <Txt size={13} color={colors.muted}>
                  {pct}%
                </Txt>
                <Txt weight="semi" size={15} style={{ minWidth: 76, textAlign: 'right' }}>
                  {formatUsd(v)}
                </Txt>
              </Pressable>
            )
          })}
        </View>
      ) : null}
    </ScrollView>
  )
}

function MonthButton({
  icon,
  label,
  disabled,
  onPress,
}: {
  icon: 'back' | 'chevron'
  label: string
  disabled: boolean
  onPress: () => void
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.round,
        disabled && { opacity: 0.35 },
        pressed && { transform: [{ scale: 0.94 }] },
      ]}
    >
      <Icon name={icon} size={18} />
    </Pressable>
  )
}

const styles = StyleSheet.create({
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 44,
  },
  round: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  totals: { flexDirection: 'row', gap: 16, marginTop: 2 },
  showing: {
    marginTop: 14,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.surface,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
  },
  week: { flexDirection: 'row', gap: GAP, marginTop: 16, marginBottom: 6 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: GAP },
  cell: {
    height: 62,
    borderRadius: 14,
    backgroundColor: colors.surface,
    alignItems: 'center',
    paddingTop: 6,
  },
  cellOn: { backgroundColor: colors.coral },
  today: { borderWidth: 1.5, borderColor: colors.coral },
  future: {
    backgroundColor: 'transparent',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.06)',
  },
  lock: { backgroundColor: colors.sunken, alignItems: 'center', justifyContent: 'center' },
  dayHead: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    marginBottom: 8,
    paddingHorizontal: 2,
  },
  day: { borderRadius: 22, backgroundColor: colors.surface, paddingHorizontal: 14 },
  dayRule: { borderBottomWidth: 1, borderColor: colors.sunken },
  empty: { alignItems: 'center', paddingTop: 28, paddingHorizontal: 20 },
  where: {
    marginTop: 22,
    borderRadius: 22,
    backgroundColor: colors.surface,
    padding: 14,
    paddingBottom: 8,
  },
  whereHead: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    paddingHorizontal: 4,
  },
  whereBar: { flexDirection: 'row', height: 14, gap: 3, marginTop: 12, marginBottom: 6 },
  whereRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 9,
    paddingHorizontal: 6,
    borderRadius: 14,
  },
  whereRowOn: { backgroundColor: colors.paper },
  dot: { width: 10, height: 10, borderRadius: 5 },
})
