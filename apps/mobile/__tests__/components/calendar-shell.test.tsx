import { expectPressFill, pressableStyle } from '../support/press-feedback';
import React from "react";
import { __setWindowDimensions } from "@/test-mocks/react-native";
import { StyleSheet, View } from "react-native";
import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import en from "@orbit/shared/i18n/en.json";
import ptBR from "@orbit/shared/i18n/pt-BR.json";

import { CalendarOptions } from '@/app/(tabs)/calendar/_components/calendar-options';
import { TrueSheet } from "@lodev09/react-native-true-sheet";
import { Sheet } from "@/components/ui/sheet";
import { createTokensV2 } from "@/lib/theme";
import { expectOptionColumn, expectOptionTwoColumns } from '../support/option-grid';
import { measureProfileRow } from '../support/profile-row-geometry';
import { reportNativeSheetReady } from '../support/native-sheet-ready';
import { TOUCH_TARGET_MIN } from "@orbit/shared/theme";
import { useUIStore } from "@/stores/ui-store";
import {
  CalendarHeader,
  CalendarLegend,
} from "@/app/(tabs)/calendar/_components/calendar-shell";
import {
  CalendarStats,
  type CalendarStat,
} from "@/app/(tabs)/calendar/_components/calendar-stats";

vi.mock('@/components/navigation/notification-bell', () => ({ NotificationBell: () => <View testID="notification-bell" /> }));

const translated = vi.hoisted((): { words: Record<string, string> } => ({ words: {} }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, params?: Record<string, unknown>) => translated.words[key] ?? (params ? `${key}:${JSON.stringify(params)}` : key), i18n: { language: 'en' } }) }));

const TestRenderer = require("react-test-renderer");


vi.mock("@/components/ui/stat-tile", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/components/ui/stat-tile")>()),
  StatTile: ({ value, label }: { value: string | number; label: string }) =>
    React.createElement(
      "View",
      null,
      React.createElement("Text", null, value),
      React.createElement("Text", null, label),
    ),
}));

vi.unmock("@/components/ui/sheet");

const nativeSheet = vi.hoisted(() => ({
  present: vi.fn(() => Promise.resolve()),
  dismiss: vi.fn(() => Promise.resolve()),
}));

vi.mock("@lodev09/react-native-true-sheet", () => ({
  TrueSheet: class TrueSheet extends React.Component<{
    header?: React.ReactElement;
    footer?: React.ReactElement;
    onMount?: () => void;
    children?: React.ReactNode;
  }> {
    present = nativeSheet.present;
    dismiss = nativeSheet.dismiss;
    componentDidMount() {
      reportNativeSheetReady(this.props);
    }
    render() {
      return <>{this.props.header}{this.props.children}</>;
    }
  },
}));

beforeEach(() => {
  __setWindowDimensions({ width: 412, height: 900, scale: 1, fontScale: 1 });
  useUIStore.setState({ openOverlayIds: [], calendarShowRecurring: true });
  nativeSheet.present.mockClear();
  nativeSheet.dismiss.mockReset().mockResolvedValue(undefined);
  translated.words = {};
});

type TestNode = { type: unknown; props: Record<string, any>; findAll: (predicate: (node: TestNode) => boolean) => TestNode[] };
type Tree = {
  toJSON: () => Parameters<typeof measureProfileRow>[0];
  unmount: () => void;
  root: { findAll: (predicate: (node: TestNode) => boolean) => TestNode[] };
};

const mountedTrees: Tree[] = [];

function mount(element: React.ReactElement): Tree {
  const tree = TestRenderer.create(element);
  mountedTrees.push(tree);
  return tree;
}

afterEach(() => {
  TestRenderer.act(() => mountedTrees.splice(0).forEach((tree) => tree.unmount()));
});

function finishNativeDismissal(tree: Tree) {
  const sheet = tree.root.findAll((node) => node.type === TrueSheet)[0]!;
  TestRenderer.act(() => sheet.props.onDidDismiss());
}

function hostTextValues(tree: Tree): unknown[] {
  return tree.root
    .findAll((node) => node.type === "Text")
    .map((node) => node.props.children);
}

function pressByAccessibilityLabel(tree: Tree, label: string) {
  const matches = tree.root.findAll(
    (node) =>
      typeof node.type === "string" && node.props.accessibilityLabel === label,
  );
  expect(matches).toHaveLength(1);
  TestRenderer.act(() => {
    matches[0]!.props.onPress();
  });
}

describe("CalendarHeader month and year navigation (mobile)", () => {
  const tokens = createTokensV2("purple", "dark");
  function renderHeader(onSelectMonth = vi.fn(), onCurrentMonth = vi.fn(), showMonthNavigation = true) {
    let tree!: Tree;
    TestRenderer.act(() => {
      tree = mount(<CalendarHeader currentMonth={new Date(2026, 3, 1)} todayKey="2026-04-08"
        previousMonthLabel="Previous month" nextMonthLabel="Next month"
        onPreviousMonth={vi.fn()} onNextMonth={vi.fn()} onCurrentMonth={onCurrentMonth}
        onSelectMonth={onSelectMonth} tokens={tokens} period={showMonthNavigation ? undefined : { view: 'week', label: "Apr 6 to 12", previousLabel: "Previous week", nextLabel: "Next week", onPrevious: vi.fn(), onNext: vi.fn(), onCurrent: vi.fn() }}
        viewSelector={<View testID="calendar-view-selector" />} />);
    });
    return tree;
  }

  it.each(['month', 'week', 'range', 'agenda'] as const)('returns through the %s label and keeps today inert', (view) => {
    const onCurrent = vi.fn();
    for (const isTodaySelected of [false, true]) {
      let tree!: Tree;
      TestRenderer.act(() => { tree = mount(<CalendarHeader currentMonth={new Date(2026, 3, 1)} todayKey="2026-04-08"
        isTodaySelected={isTodaySelected} previousMonthLabel="Previous" nextMonthLabel="Next"
        onPreviousMonth={vi.fn()} onNextMonth={vi.fn()} onCurrentMonth={onCurrent} onSelectMonth={vi.fn()} tokens={tokens}
        period={view === 'month' ? undefined : { view, label: 'Apr 6 to 12', previousLabel: 'Previous', nextLabel: 'Next',
          onPrevious: vi.fn(), onNext: vi.fn(), onCurrent }} />); });
      const label = tree.root.findAll((node) => node.type === 'Pressable' &&
        node.props.accessibilityLabel === (view === 'month' ? 'April, dates.goToToday' : 'calendar.period.goToCurrent:{"period":"Apr 6 to 12"}'))[0]!;
      expect(label.props.accessibilityState).toEqual({ disabled: isTodaySelected });
      TestRenderer.act(() => label.props.onFocus({ target: 1, currentTarget: 1 }));
      const indicators = tree.root.findAll((node) => node.type === 'View' && StyleSheet.flatten(node.props.style)?.outlineWidth === 2);
      expect(indicators).toHaveLength(1);
      TestRenderer.act(() => label.props.onBlur({ target: 1, currentTarget: 1 }));
      const style = pressableStyle(label, false);
      expect(style.minHeight).toBeGreaterThanOrEqual(48);
      expect(style.minWidth).toBeGreaterThanOrEqual(48);
      TestRenderer.act(() => label.props.onPress());
      expect(onCurrent).toHaveBeenCalledOnce();
      expect(nativeSheet.present).not.toHaveBeenCalled();
    }
  });

  it('returns through the month label without presenting the month picker', () => {
    const onCurrentMonth = vi.fn();
    let tree!: Tree;
    TestRenderer.act(() => { tree = mount(<CalendarHeader currentMonth={new Date(2026, 2, 1)} todayKey="2026-04-08"
      previousMonthLabel="Previous" nextMonthLabel="Next" onPreviousMonth={vi.fn()} onNextMonth={vi.fn()}
      onCurrentMonth={onCurrentMonth} onSelectMonth={vi.fn()} tokens={tokens} />); });
    const title = tree.root.findAll((node) => node.type === 'Pressable' &&
      node.props.accessibilityLabel.startsWith('March,'))[0]!;
    TestRenderer.act(() => title.props.onPress());
    expect(onCurrentMonth).toHaveBeenCalledOnce();
    expect(nativeSheet.present).not.toHaveBeenCalled();
  });

  it.each(['light', 'dark'] as const)('paints ghost header controls in %s mode', (mode) => {
    const themedTokens = createTokensV2('purple', mode);
    let tree!: Tree;
    TestRenderer.act(() => {
      tree = mount(<CalendarHeader currentMonth={new Date(2026, 3, 1)} todayKey="2026-04-08" previousMonthLabel="Previous" nextMonthLabel="Next" onPreviousMonth={vi.fn()} onNextMonth={vi.fn()} onCurrentMonth={vi.fn()} onSelectMonth={vi.fn()} tokens={themedTokens} />);
    });
    for (const label of ['Previous', 'Next']) {
      const control = tree.root.findAll((node) => node.type === 'Pressable' && node.props.accessibilityLabel === label)[0]!;
      expect(pressableStyle(control, false)).toMatchObject({ backgroundColor: 'transparent' });
      expect(pressableStyle(control, false)).toMatchObject({ borderWidth: 1.5, borderColor: themedTokens.hairlineStrong });
      expectPressFill(tree, label, themedTokens.bgHover, 9999);
    }
    const title = tree.root.findAll((node) => node.type === 'Pressable' && node.props.accessibilityLabel === 'April, calendar.monthPicker')[0]!;
    expect(pressableStyle(title, false)).toMatchObject({ backgroundColor: 'transparent', borderRadius: 12 });
    expectPressFill(tree, 'April, calendar.monthPicker', themedTokens.bgHover, 12);
  });

  it("removes the month navigation row in the other views", () => {
    const tree = renderHeader(vi.fn(), vi.fn(), false);
    expect(tree.root.findAll((node) => node.props.testID === "calendar-month-navigation")).toHaveLength(0);
    expect(tree.root.findAll((node) => typeof node.type === "string" && node.props.testID === "calendar-view-selector")).toHaveLength(1);
  });

  it.each([320, 412, 1352])("keeps one month control at %ipx with a padded 48 target", (width) => {
    __setWindowDimensions({ width, height: 900, scale: 1, fontScale: 1 });
    const tree = renderHeader();
    expect(hostTextValues(tree).flat()).toContain("April");
    expect(hostTextValues(tree)).not.toContain(2026);
    const title = tree.root.findAll((node) => node.type === "Text" && Array.isArray(node.props.children) && node.props.children[0] === "April")[0];
    expect(StyleSheet.flatten(title?.props.style).fontSize).toBe(22);
    for (const label of ['Previous month', 'Next month']) expectPressFill(tree, label, tokens.bgHover, 9999);
    expectPressFill(tree, 'April, calendar.monthPicker', tokens.bgHover, 12);
  });

  it("keeps year browsing local and reports a chosen month after native dismissal", () => {
    const onSelectMonth = vi.fn();
    const tree = renderHeader(onSelectMonth);
    pressByAccessibilityLabel(tree, "April, calendar.monthPicker");
    expect(useUIStore.getState().openOverlayIds).toHaveLength(1);
    const selectedMonth = tree.root.findAll((node) => node.type === "Pressable" && node.props.accessibilityLabel === "April" && node.props.accessibilityState?.selected === true);
    expect(selectedMonth).toHaveLength(1);
    const selectedMonthStyle = pressableStyle(selectedMonth[0]!, false);
    expect(selectedMonthStyle.borderWidth).toBeUndefined();
    expect(selectedMonthStyle).toMatchObject({ padding: 8, outlineWidth: 2, outlineOffset: -2, outlineStyle: "solid", outlineColor: createTokensV2("purple", "dark").fg1 });
    pressByAccessibilityLabel(tree, "2026, common.selectYear");
    expect(tree.root.findAll((node) => node.type === "ScrollView")).toHaveLength(1);
    expect(tree.root.findAll((node) => node.props.testID === "sheet-body-scroll")).toHaveLength(0);
    pressByAccessibilityLabel(tree, "2030");
    expect(onSelectMonth).not.toHaveBeenCalled();
    pressByAccessibilityLabel(tree, "April");
    expect(nativeSheet.dismiss).toHaveBeenCalledOnce();
    expect(onSelectMonth).not.toHaveBeenCalled();
    finishNativeDismissal(tree);
    expect(onSelectMonth).toHaveBeenCalledWith(3, 2030);
    expect(useUIStore.getState().openOverlayIds).toHaveLength(0);
  });

  it("preserves the date on cancellation and recovers from rejected dismissal", async () => {
    const onSelectMonth = vi.fn();
    const tree = renderHeader(onSelectMonth);
    pressByAccessibilityLabel(tree, "April, calendar.monthPicker");
    pressByAccessibilityLabel(tree, "common.close");
    finishNativeDismissal(tree);
    expect(onSelectMonth).not.toHaveBeenCalled();
    pressByAccessibilityLabel(tree, "April, calendar.monthPicker");
    nativeSheet.dismiss.mockRejectedValueOnce(new Error("Dismissal rejected"));
    await TestRenderer.act(async () => { pressByAccessibilityLabel(tree, "April"); await Promise.resolve(); });
    expect(onSelectMonth).not.toHaveBeenCalled();
    expect(tree.root.findAll((node) => node.type === Sheet)).toHaveLength(1);
    await TestRenderer.act(async () => { pressByAccessibilityLabel(tree, "April"); await Promise.resolve(); });
    finishNativeDismissal(tree);
    expect(onSelectMonth).toHaveBeenCalledExactlyOnceWith(3, 2026);
  });
});

describe("CalendarHeader period navigation (mobile)", () => {
  it("renders the week label and fires the week navigation handlers", () => {
    const onPreviousWeek = vi.fn();
    const onNextWeek = vi.fn();
    const onCurrentWeek = vi.fn();
    const tokens = createTokensV2("purple", "dark");

    let tree: Tree;
    TestRenderer.act(() => {
      tree = mount(
        <CalendarHeader currentMonth={new Date(2026, 9, 1)} todayKey="2026-10-05" previousMonthLabel="Previous month" nextMonthLabel="Next month" onPreviousMonth={vi.fn()} onNextMonth={vi.fn()} onCurrentMonth={vi.fn()} onSelectMonth={vi.fn()} tokens={tokens} period={{ view: 'week', label: "Apr 6 to Apr 12", previousLabel: "Previous week", nextLabel: "Next week", onPrevious: onPreviousWeek, onNext: onNextWeek, onCurrent: onCurrentWeek }} />,
      );
    });

    expect(hostTextValues(tree!)).toContain("Apr 6 to Apr 12");
    for (const label of ['Previous week', 'Next week']) expectPressFill(tree!, label, tokens.bgHover, 9999);
    const current = tree!.root.findAll((node) => node.type === 'Pressable' && node.props.accessibilityLabel === 'calendar.period.goToCurrent:{"period":"Apr 6 to Apr 12"}')[0]!;
    expect.soft(current.props.hitSlop).toBeUndefined();
    expect.soft(pressableStyle(current, false)).toMatchObject({
      backgroundColor: 'transparent', minHeight: TOUCH_TARGET_MIN, borderRadius: 12, paddingHorizontal: 16,
    });
    expect.soft(pressableStyle(current, true)).toMatchObject({
      backgroundColor: tokens.bgHover, borderRadius: 12, overflow: 'hidden',
    });
    pressByAccessibilityLabel(tree!, "Previous week");
    pressByAccessibilityLabel(tree!, "Next week");
    pressByAccessibilityLabel(tree!, 'calendar.period.goToCurrent:{"period":"Apr 6 to Apr 12"}');
    expect(onPreviousWeek).toHaveBeenCalledTimes(1);
    expect(onNextWeek).toHaveBeenCalledTimes(1);
    expect(onCurrentWeek).toHaveBeenCalledTimes(1);
  });
});

describe('CalendarHeader shared navigation', () => {
  it.each(['month', 'week', 'range', 'agenda'] as const)('renders one navigation row with shared targets in %s', async (view) => {
    const tokens = createTokensV2('purple', 'dark');
    let tree!: Tree;
    TestRenderer.act(() => { tree = mount(<CalendarHeader currentMonth={new Date(2026, 9, 1)} todayKey="2026-10-05"
      previousMonthLabel="Previous" nextMonthLabel="Next" onPreviousMonth={vi.fn()} onNextMonth={vi.fn()} onCurrentMonth={vi.fn()} onSelectMonth={vi.fn()} tokens={tokens}
      period={view === 'month' ? undefined : { view, label: 'Oct 5 to Oct 11', previousLabel: 'Previous', nextLabel: 'Next', onPrevious: vi.fn(), onNext: vi.fn(), onCurrent: vi.fn(), nextDisabled: view === 'range' }} />); });
    expect(tree.root.findAll((node) => typeof node.type === 'string' && typeof node.props.testID === 'string' && node.props.testID.endsWith('-navigation'))).toHaveLength(1);
    for (const width of [320, 412, 600, 840]) {
      const geometry = measureProfileRow(tree.toJSON().children![0] as Parameters<typeof measureProfileRow>[0], width, 1);
      expect(geometry.height).toBe(48);
      expect(geometry.controls.every((control) => control.targetWidth >= 48 && control.targetHeight >= 48)).toBe(true);
    }
    const controls = tree.root.findAll((node) => node.type === 'Pressable');
    expect(controls).toHaveLength(view === 'month' ? 4 : 3);
    for (const index of [0, controls.length - 1]) {
      expect(pressableStyle(controls[index]!, false)).toMatchObject({ height: 44, width: 44, minHeight: 44, minWidth: 44, borderRadius: 9999, borderWidth: 1.5, borderColor: tokens.hairlineStrong });
      expect(controls[index]!.props.hitSlop).toBe(2);
      if (controls[index]!.props.disabled) expect(pressableStyle(controls[index]!, true).backgroundColor).toBe('transparent');
      else expectPressFill(tree, index === 0 ? 'Previous' : 'Next', tokens.bgHover, 9999);
    }
    const title = pressableStyle(controls[1]!, false);
    expect(title).toMatchObject({ borderRadius: 12, backgroundColor: 'transparent', paddingHorizontal: view === 'month' ? 8 : 16, paddingVertical: 8 });
    expect(title.borderWidth).toBeUndefined();
    expect(pressableStyle(controls[1]!, true).backgroundColor).toBe(tokens.bgHover);
    await TestRenderer.act(() => { controls[1]!.props.onHoverIn?.({}); });
    expect(pressableStyle(controls[1]!, false).backgroundColor).toBe(tokens.bgHover);
    await TestRenderer.act(() => { controls[1]!.props.onHoverOut?.({}); controls[1]!.props.onFocus?.({ target: 1, currentTarget: 1 }); });
    expect(pressableStyle(controls[1]!, false).backgroundColor).toBe(tokens.bgHover);
    await TestRenderer.act(() => { controls[1]!.props.onBlur?.({ target: 1, currentTarget: 1 }); });
    expect(pressableStyle(controls[1]!, false).backgroundColor).toBe('transparent');
    expect(Boolean(controls.at(-1)!.props.disabled)).toBe(view === 'range');
  });
});

describe("CalendarLegend (mobile)", () => {
  it.each([
    [en, ["all logged", "part done", "nothing logged", "can log"], "Range", "Open in Today", ["Previous range", "Next range"], ["done", "not logged", "indulged", "resisted"]],
    [ptBR, ["tudo registrado", "parcial", "nada registrado", "pode registrar"], "Período", "Abrir no Hoje", ["Período anterior", "Período seguinte"], ["feito", "sem registro", "cedeu", "resistiu"]],
  ])("uses the drawn calendar words in each locale", (locale, legendWords, rangeWord, dayLink, rangePager, statusWords) => {
    expect([locale.calendar.legend.full, locale.calendar.legend.partial, locale.calendar.legend.none, locale.calendar.legend.loggable]).toEqual(legendWords);
    expect([locale.calendar.dayCell.full, locale.calendar.dayCell.partial, locale.calendar.dayCell.none]).toEqual(legendWords.slice(0, 3));
    expect(locale.calendar.view.range).toBe(rangeWord);
    expect(locale.calendar.goToDay).toBe(dayLink);
    expect([locale.calendar.range.previous, locale.calendar.range.next]).toEqual(rangePager);
    expect([locale.calendar.status.completed, locale.calendar.status.missed, locale.calendar.status.indulged, locale.calendar.status.resisted]).toEqual(statusWords);
    let tree: Tree;
    TestRenderer.act(() => {
      tree = mount(<CalendarLegend loggableLabel={locale.calendar.legend.loggable} fullLabel={locale.calendar.legend.full} partialLabel={locale.calendar.legend.partial} noneLabel={locale.calendar.legend.none} tokens={createTokensV2("purple", "dark")} />);
    });
    expect(hostTextValues(tree!)).toEqual(legendWords);
  });

  it("renders all four status labels", () => {
    const tokens = createTokensV2("purple", "dark");
    let tree: Tree;
    TestRenderer.act(() => {
      tree = mount(
        <CalendarLegend
          loggableLabel="Can log"
          fullLabel="All done"
          partialLabel="Partial"
          noneLabel="None logged"
          tokens={tokens}
        />,
      );
    });

    const texts = hostTextValues(tree!);
    expect(texts).toEqual(
      expect.arrayContaining(["Can log", "All done", "Partial", "None logged"]),
    );
    expect(tree!.root.findAll((node) => node.type === "View" && node.props.testID === "calendar-legend-full")).toHaveLength(1);
    expect(tree!.root.findAll((node) => node.type === "Svg" && node.props.testID === "calendar-legend-partial")).toHaveLength(1);
    expect(tree!.root.findAll((node) => node.type === "View" && node.props.testID === "calendar-legend-none")).toHaveLength(1);
    const partialArc = tree!.root.findAll(
      (node) => node.type === "Circle" && node.props.stroke === tokens.primary,
    );
    const partialTrack = tree!.root.findAll(
      (node) => node.type === "Circle" && node.props.stroke === tokens.statusEmpty,
    );
    expect(partialTrack).toHaveLength(1);
    expect(partialArc).toHaveLength(1);
    expect(partialArc[0]?.props).toMatchObject({ cx: 7, cy: 7, r: 6.25, strokeWidth: 1.5, rotation: -135, origin: "7, 7", strokeDasharray: [Math.PI * 6.25, Math.PI * 12.5] });
    expect(partialTrack[0]?.props).toMatchObject({ cx: 7, cy: 7, r: 6.25, strokeWidth: 1.5 });
    const noneMark = tree!.root.findAll(
      (node) => node.type === "View" && node.props.testID === "calendar-legend-none",
    )[0];
    expect(StyleSheet.flatten(noneMark?.props.style)).toMatchObject({ borderColor: tokens.statusEmpty, borderWidth: 1.5 });
    expect(StyleSheet.flatten(noneMark?.props.style).backgroundColor).toBeUndefined();
    const loggableMark = tree!.root.findAll(
      (node) => node.type === "View" && node.props.testID === "calendar-legend-loggable",
    )[0];
    expect(StyleSheet.flatten(loggableMark?.props.style)).toMatchObject({
      backgroundColor: tokens.bgWell,
      borderColor: tokens.hairline,
      borderWidth: 1,
    });
    for (const outcome of ["full", "none", "loggable"]) {
      const mark = tree!.root.findAll((node) => node.type === "View" && node.props.testID === `calendar-legend-${outcome}`);
      expect(mark).toHaveLength(1);
      expect(StyleSheet.flatten(mark[0]?.props.style)).toMatchObject({ width: 14, height: 14 });
    }
    const partialMark = tree!.root.findAll((node) => node.type === "Svg" && node.props.testID === "calendar-legend-partial")[0];
    expect(partialMark?.props).toMatchObject({ width: 14, height: 14 });
    const legendRows = tree!.root.findAll((node) => node.type === "View" && React.Children.toArray(node.props.children).some((child) => React.isValidElement<{ testID?: string }>(child) && String(child.props.testID ?? "").startsWith("calendar-legend-")));
    expect(legendRows).toHaveLength(4);
    for (const row of legendRows) expect(StyleSheet.flatten(row.props.style)).toMatchObject({ flexDirection: "row", gap: 8 });
  });
});

describe("CalendarStats (mobile)", () => {
  const stats = [
    { key: "bestStreak", value: 5, label: "Best streak" },
    { key: "totalLogs", value: 42, label: "Logs" },
    { key: "missed", value: 3, label: "Missed" },
  ] as const satisfies readonly [CalendarStat, CalendarStat, CalendarStat];

  it("renders the three month figures in one row", () => {
    let tree: Tree;
    TestRenderer.act(() => {
      tree = mount(
        <CalendarStats stats={stats} />,
      );
    });

    const texts = hostTextValues(tree!);
    const statsRow = tree!.root.findAll(
      (node) => node.type === "View" && node.props.testID === "calendar-stats",
    )[0]!;
    expect(StyleSheet.flatten(statsRow.props.style)).toMatchObject({
      flexDirection: "row",
      gap: 16,
    });
    expect(statsRow.props.children).toHaveLength(3);
    expect(texts).toContain("Best streak");
    expect(texts).toContain("Logs");
    expect(texts).toContain("Missed");
  });

  it("keeps loading and loaded row spacing identical", () => {
    let loadingTree: Tree;
    let loadedTree: Tree;
    TestRenderer.act(() => {
      loadingTree = TestRenderer.create(
        <CalendarStats stats={stats} state="loading" loadingLabel="Loading stats" />,
      );
      loadedTree = TestRenderer.create(<CalendarStats stats={stats} />);
    });

    const row = (tree: Tree) => tree.root.findAll(
      (node) => node.type === "View" && node.props.testID === "calendar-stats",
    )[0]!;
    expect(StyleSheet.flatten(row(loadingTree!).props.style))
      .toEqual(StyleSheet.flatten(row(loadedTree!).props.style));
    expect(row(loadingTree!).props.children).toHaveLength(3);
    expect(row(loadedTree!).props.children).toHaveLength(3);
  });
});

describe('Calendar options (mobile)', () => {
  it('keeps Google Calendar gated by its owner and waits for native dismissal', async () => {
    const onGoogleCalendar = vi.fn();
    let tree!: Tree;
    TestRenderer.act(() => { tree = mount(<CalendarOptions tokens={createTokensV2('purple', 'dark')} onGoogleCalendar={onGoogleCalendar} />); });
    pressByAccessibilityLabel(tree, 'calendar.options');
    nativeSheet.dismiss.mockRejectedValueOnce(new Error('Dismissal rejected'));
    await TestRenderer.act(async () => { pressByAccessibilityLabel(tree, 'calendar.googleCalendar'); await Promise.resolve(); });
    expect(onGoogleCalendar).not.toHaveBeenCalled();
    expect(tree.root.findAll((node) => node.type === Sheet)).toHaveLength(1);
    pressByAccessibilityLabel(tree, 'calendar.googleCalendar');
    expect(onGoogleCalendar).not.toHaveBeenCalled();
    finishNativeDismissal(tree);
    expect(onGoogleCalendar).toHaveBeenCalledOnce();
  });

  it('disables Google Calendar when its owner supplies no action', () => {
    let tree!: Tree;
    TestRenderer.act(() => { tree = mount(<CalendarOptions tokens={createTokensV2('purple', 'dark')} />); });
    pressByAccessibilityLabel(tree, 'calendar.options');
    const google = tree.root.findAll((node) => node.type === 'Pressable' && node.props.accessibilityLabel === 'calendar.googleCalendar')[0]!;
    expect(google.props.disabled).toBe(true);
    expect(google.props.accessibilityState.disabled).toBe(true);
  });

  it.each([320, 360, 384, 412, 600].flatMap((width) => [en, ptBR].flatMap((words) => [1, 2].map((fontScale) => ({ width, words, fontScale })))))('aligns option labels with the sheet title at $width, scale $fontScale', ({ width, words, fontScale }) => {
    TestRenderer.act(() => { __setWindowDimensions({ width, height: 900, scale: 1, fontScale }); });
    translated.words = { 'calendar.options': words.calendar.options, 'calendar.showRecurring': words.calendar.showRecurring, 'calendar.googleCalendar': words.calendar.googleCalendar, 'calendar.legendTitle': words.calendar.legendTitle };
    let tree!: Tree;
    TestRenderer.act(() => { tree = mount(<CalendarOptions tokens={createTokensV2('purple', 'dark')} onGoogleCalendar={vi.fn()} />); });
    pressByAccessibilityLabel(tree, words.calendar.options);
    const geometry = measureProfileRow(tree.toJSON(), width, fontScale);
    const title = geometry.texts.find((text) => text.label === words.calendar.options)!;
    expect(title.left).toBe(24);
    if (fontScale === 2) {
      const text = geometry.texts.find((text) => text.label === words.calendar.showRecurring)!;
      const tick = geometry.parts.find((part) => part.slot === 'check-row-tick')!;
      expect(tick.top + tick.height / 2).toBeCloseTo(text.top + text.height / text.lines / 2, 0);
    }
    for (const label of [words.calendar.showRecurring, words.calendar.googleCalendar, words.calendar.legendTitle]) {
      const text = geometry.texts.find((text) => text.label === label)!;
      expect(text.left).toBe(title.left);
      expect(text.clipped).toBe(false);
      if (fontScale === 1) expect(text.lines).toBe(1);
      const control = geometry.controls.find((control) => control.labels.includes(label))!;
      expect(control.height).toBeGreaterThanOrEqual(52);
      if (fontScale === 2) expect(control.height).toBeGreaterThan(52);
    }
  });

  it('closes the menu before changing the filter or opening the legend', () => {
    let tree!: Tree;
    TestRenderer.act(() => { tree = mount(<CalendarOptions tokens={createTokensV2('purple', 'dark')} onGoogleCalendar={vi.fn()} />); });
    expect(hostTextValues(tree)).not.toContain('calendar.legend.loggable');
    pressByAccessibilityLabel(tree, 'calendar.options');
    const recurring = tree.root.findAll((node) => typeof node.type === 'string' && node.props.accessibilityRole === 'checkbox')[0]!;
    expect(recurring.props.accessibilityState.checked).toBe(true);
    TestRenderer.act(() => recurring.props.onPress());
    expect(useUIStore.getState().calendarShowRecurring).toBe(true);
    finishNativeDismissal(tree);
    expect(useUIStore.getState().calendarShowRecurring).toBe(false);
    pressByAccessibilityLabel(tree, 'calendar.options');
    const legend = tree.root.findAll((node) => typeof node.type === 'string' && node.props.accessibilityRole === 'button' && node.props.accessibilityLabel === 'calendar.legendTitle')[0]!;
    TestRenderer.act(() => legend.props.onPress());
    expect(hostTextValues(tree)).not.toContain('calendar.legend.loggable');
    finishNativeDismissal(tree);
    expect(hostTextValues(tree)).toContain('calendar.legend.loggable');
    expect(tree.root.findAll((node) => node.type === Sheet)).toHaveLength(1);
  });
});

describe("the month picker as one question (mobile)", () => {
  const tokens = createTokensV2("purple", "dark");
  function pickerWords(words: typeof en) {
    return { 'calendar.monthPicker': words.calendar.monthPicker, 'calendar.monthPickerQuestion': words.calendar.monthPickerQuestion, 'dates.today': words.dates.today,
      'calendar.monthPickerLastMonth': words.calendar.monthPickerLastMonth, 'calendar.monthPickerTyped': words.calendar.monthPickerTyped,
      'calendar.monthPickerTypedPlaceholder': words.calendar.monthPickerTypedPlaceholder, 'calendar.monthPickerTypedSubmit': words.calendar.monthPickerTypedSubmit,
      'calendar.monthPickerTypedUnresolved': words.calendar.monthPickerTypedUnresolved, 'common.selectYear': words.common.selectYear };
  }

  function renderGuided(words: typeof en = en, guided = true) {
    translated.words = pickerWords(words);
    const handlers = { onCurrentMonth: vi.fn(), onSelectMonth: vi.fn(), onSelectDate: vi.fn() };
    let tree!: Tree;
    TestRenderer.act(() => {
      tree = mount(<CalendarHeader currentMonth={new Date(2026, 11, 1)} todayKey="2026-11-13" previousMonthLabel="Previous month" nextMonthLabel="Next month"
        onPreviousMonth={vi.fn()} onNextMonth={vi.fn()} tokens={tokens} guided={guided} {...handlers} />);
    });
    pressByAccessibilityLabel(tree, `December, ${words.calendar.monthPicker}`);
    return { tree, handlers };
  }

  function typeAndSubmit(tree: Tree, words: typeof en, phrase: string) {
    const field = tree.root.findAll((node) => typeof node.type === 'string' && node.props.accessibilityLabel === words.calendar.monthPickerTyped && typeof node.props.onChangeText === 'function')[0]!;
    TestRenderer.act(() => field.props.onChangeText(phrase));
    const action = tree.root.findAll((node) => typeof node.type === 'string' && typeof node.props.onPress === 'function'
      && node.findAll((child) => child.type === 'Text' && child.props.children === words.calendar.monthPickerTypedSubmit).length > 0).at(-1)!;
    TestRenderer.act(() => action.props.onPress());
  }

  it.each([en, ptBR])('shows the question as the title, two quick options and the free path', (words) => {
    const { tree } = renderGuided(words);
    const texts = hostTextValues(tree);
    expect(texts).toContain(words.calendar.monthPickerQuestion);
    expect(texts).toContain(words.dates.today);
    expect(texts).toContain(words.calendar.monthPickerLastMonth);
    expect(tree.root.findAll((node) => node.props.testID === 'calendar-jump-question').length).toBeGreaterThan(0);
    expect(tree.root.findAll((node) => typeof node.type === 'string' && node.props.accessibilityLabel === `2026, ${words.common.selectYear}`)).toHaveLength(1);
  });

  it.each([[412, expectOptionColumn], [1024, expectOptionTwoColumns]] as const)('lays the jump options out for a %i dp window', (width, expectGrid) => {
    __setWindowDimensions({ width: width, height: 900, scale: 1, fontScale: 1 });
    expectGrid(renderGuided().tree.root);
  });

  it('answers Today and Last month in one press each', () => {
    const today = renderGuided();
    pressByAccessibilityLabel(today.tree, en.dates.today);
    finishNativeDismissal(today.tree);
    expect(today.handlers.onCurrentMonth).toHaveBeenCalledTimes(1);
    const last = renderGuided();
    pressByAccessibilityLabel(last.tree, en.calendar.monthPickerLastMonth);
    finishNativeDismissal(last.tree);
    expect(last.handlers.onSelectMonth).toHaveBeenCalledWith(9, 2026);
  });

  it.each([
    ['dia 20', '2026-12-20'],
    ['sexta, dia 20', '2027-08-20'],
  ])('selects the typed "%s"', (phrase, date) => {
    const { tree, handlers } = renderGuided(ptBR);
    typeAndSubmit(tree, ptBR, phrase);
    finishNativeDismissal(tree);
    expect(handlers.onSelectDate).toHaveBeenCalledWith(date);
  });

  it('keeps the sheet open with one line of guidance when the text does not resolve', () => {
    const { tree, handlers } = renderGuided();
    typeAndSubmit(tree, en, 'whenever');
    expect(nativeSheet.dismiss).not.toHaveBeenCalled();
    expect(handlers.onSelectDate).not.toHaveBeenCalled();
    expect(hostTextValues(tree)).toContain(en.calendar.monthPickerTypedUnresolved);
  });

  it('keeps the current picker with the guided flows off', () => {
    const { tree } = renderGuided(en, false);
    expect(hostTextValues(tree)).not.toContain(en.calendar.monthPickerQuestion);
    expect(tree.root.findAll((node) => node.props.testID === 'calendar-jump-question')).toHaveLength(0);
  });

  it('titles the legend with the question and keeps the four marks', () => {
    translated.words = { 'calendar.options': en.calendar.options, 'calendar.legendTitle': en.calendar.legendTitle, 'calendar.legendQuestion': en.calendar.legendQuestion };
    let tree!: Tree;
    TestRenderer.act(() => { tree = mount(<CalendarOptions tokens={tokens} onGoogleCalendar={vi.fn()} guided />); });
    pressByAccessibilityLabel(tree, en.calendar.options);
    pressByAccessibilityLabel(tree, en.calendar.legendTitle);
    finishNativeDismissal(tree);
    const texts = hostTextValues(tree);
    expect(texts).toContain(en.calendar.legendQuestion);
    for (const mark of ['full', 'partial', 'none', 'loggable']) expect(texts).toContain(`calendar.legend.${mark}`);
  });
});
