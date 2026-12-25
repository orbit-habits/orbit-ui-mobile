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
import { CalendarPicker } from '@/app/(tabs)/calendar/_components/calendar-picker';
import { measureProfileRow } from '../support/profile-row-geometry';
import { reportNativeSheetReady } from '../support/native-sheet-ready';
import { useUIStore } from "@/stores/ui-store";
import {
  CalendarHeader,
  CalendarLegend,
} from "@/app/(tabs)/calendar/_components/calendar-shell";

vi.mock('@/components/navigation/notification-bell', () => ({ NotificationBell: () => <View testID="notification-bell" /> }));

const translated = vi.hoisted((): { words: Record<string, string> } => ({ words: {} }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, params?: Record<string, unknown>) => translated.words[key] ?? (params ? `${key}:${JSON.stringify(params)}` : key), i18n: { language: 'en' } }) }));

const TestRenderer = require("react-test-renderer");


vi.unmock("@/components/ui/sheet");

const nativeSheet = vi.hoisted(() => ({
  present: vi.fn(() => Promise.resolve()),
  dismiss: vi.fn(() => Promise.resolve()),
}));

vi.mock("@lodev09/react-native-true-sheet", () => ({
  TrueSheetOverlay: ({ children }: { children?: React.ReactNode }) => <>{children}</>,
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

describe("CalendarHeader (mobile)", () => {
  const tokens = createTokensV2("purple", "dark");
  function mountHeader(props: Partial<React.ComponentProps<typeof CalendarHeader>> & { view?: 'month' | 'week' | 'range' | 'agenda' } = {}) {
    const { view = 'month', ...rest } = props;
    let tree!: Tree;
    TestRenderer.act(() => { tree = mount(<CalendarHeader currentMonth={new Date(2026, 3, 1)} todayKey="2026-04-08"
      previousMonthLabel="Previous month" nextMonthLabel="Next month" onPreviousMonth={vi.fn()} onNextMonth={vi.fn()} onCurrentMonth={vi.fn()} tokens={tokens}
      period={view === 'month' ? undefined : { view, label: 'Apr 6 to 12', previousLabel: 'Previous', nextLabel: 'Next', onPrevious: vi.fn(), onNext: vi.fn(), onCurrent: vi.fn() }} {...rest} />); });
    return tree;
  }

  it.each(['month', 'week', 'range', 'agenda'] as const)('returns through the %s label and keeps today inert', (view) => {
    const onCurrent = vi.fn();
    for (const isTodaySelected of [false, true]) {
      const tree = mountHeader({ view, isTodaySelected, onCurrentMonth: onCurrent,
        period: view === 'month' ? undefined : { view, label: 'Apr 6 to 12', previousLabel: 'Previous', nextLabel: 'Next', onPrevious: vi.fn(), onNext: vi.fn(), onCurrent } });
      const label = tree.root.findAll((node) => node.type === 'Pressable' &&
        node.props.accessibilityLabel === (view === 'month' ? 'April, dates.goToToday' : 'calendar.period.goToCurrent:{"period":"Apr 6 to 12"}'))[0]!;
      expect(label.props.accessibilityState).toEqual({ disabled: isTodaySelected });
      TestRenderer.act(() => label.props.onPress());
      expect(onCurrent).toHaveBeenCalledTimes(isTodaySelected ? 0 : 1);
      onCurrent.mockClear();
      expect(nativeSheet.present).not.toHaveBeenCalled();
    }
  });

  it('shows the month and its year only when the year is not the present one, and no month picker', () => {
    const tree = mountHeader({ currentMonth: new Date(2030, 2, 1) });
    expect(hostTextValues(tree).flat()).toContain('March');
    expect(tree.root.findAll((node) => node.type === Sheet)).toHaveLength(0);
    expect(tree.root.findAll((node) => node.type === 'Pressable' && String(node.props.accessibilityLabel).startsWith('March 2030,'))).toHaveLength(1);
  });

  it.each(['month', 'week', 'range', 'agenda'] as const)('renders one navigation row with the name and two arrows in %s', (view) => {
    const tree = mountHeader({ view });
    expect(tree.root.findAll((node) => typeof node.type === 'string' && typeof node.props.testID === 'string' && node.props.testID.endsWith('-navigation'))).toHaveLength(1);
    const controls = tree.root.findAll((node) => node.type === 'Pressable');
    expect(controls).toHaveLength(3);
    for (const width of [360, 412, 600, 840]) {
      const geometry = measureProfileRow(tree.toJSON().children![0] as Parameters<typeof measureProfileRow>[0], width, 1);
      expect(geometry.controls).toHaveLength(3);
      expect(geometry.controls.every((control) => control.targetWidth >= 44 && control.targetHeight >= 44)).toBe(true);
    }
  });

  it('turns off the next arrow of the last period', () => {
    const onNext = vi.fn();
    const tree = mountHeader({ period: { view: 'range', label: 'Apr 1 to 14', previousLabel: 'Previous', nextLabel: 'Next', nextDisabled: true, onPrevious: vi.fn(), onNext, onCurrent: vi.fn() } });
    const next = tree.root.findAll((node) => node.type === 'Pressable' && node.props.accessibilityLabel === 'Next')[0]!;
    expect(next.props.disabled).toBe(true);
  });

  it('fires the previous, next and current handlers of the period', () => {
    const period = { view: 'week' as const, label: 'Apr 6 to Apr 12', previousLabel: 'Previous week', nextLabel: 'Next week', onPrevious: vi.fn(), onNext: vi.fn(), onCurrent: vi.fn() };
    const tree = mountHeader({ period });
    expect(hostTextValues(tree).flat()).toContain('Apr 6 to Apr 12');
    pressByAccessibilityLabel(tree, 'Previous week');
    pressByAccessibilityLabel(tree, 'Next week');
    pressByAccessibilityLabel(tree, 'calendar.period.goToCurrent:{"period":"Apr 6 to Apr 12"}');
    expect(period.onPrevious).toHaveBeenCalledTimes(1);
    expect(period.onNext).toHaveBeenCalledTimes(1);
    expect(period.onCurrent).toHaveBeenCalledTimes(1);
  });
});

describe("CalendarLegend (mobile)", () => {
  it.each([
    [en, ["All logged", "Part done", "Nothing logged", "You can still log it"], "Range", "Open in Today", ["Previous range", "Next range"], ["done", "not logged", "indulged", "resisted"]],
    [ptBR, ["Tudo registrado", "Parcial", "Nada registrado", "Ainda dá para marcar"], "Período", "Abrir no Hoje", ["Período anterior", "Período seguinte"], ["feito", "sem registro", "cedeu", "resistiu"]],
  ])("uses the drawn calendar words in each locale", (locale, legendWords, rangeWord, dayLink, rangePager, statusWords) => {
    expect([locale.calendar.legend.full, locale.calendar.legend.partial, locale.calendar.legend.none, locale.calendar.legend.loggable]).toEqual(legendWords);
    expect([locale.calendar.dayCell.full, locale.calendar.dayCell.partial, locale.calendar.dayCell.none]).toEqual(legendWords.slice(0, 3).map((word) => word.toLowerCase()));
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
    const mark = (outcome: string) => {
      const found = tree!.root.findAll((node) => node.type === "View" && node.props.testID === `calendar-legend-${outcome}`);
      expect(found).toHaveLength(1);
      return StyleSheet.flatten(found[0]?.props.style);
    };
    for (const outcome of ["full", "partial", "none", "loggable"]) expect(mark(outcome)).toMatchObject({ width: 24, height: 24 });
    for (const outcome of ["full", "partial", "none"]) expect(mark(outcome).backgroundColor).toBeUndefined();
    expect(mark("loggable")).toMatchObject({ backgroundColor: tokens.primary });
    const legendRows = tree!.root.findAll((node) => node.type === "View" && React.Children.toArray(node.props.children).some((child) => React.isValidElement<{ testID?: string }>(child) && String(child.props.testID ?? "").startsWith("calendar-legend-")));
    expect(legendRows).toHaveLength(4);
    for (const row of legendRows) expect(StyleSheet.flatten(row.props.style)).toMatchObject({ flexDirection: "row", gap: 8 });
  });
});

describe('Calendar options (mobile)', () => {
  const mountOptions = (props: Partial<React.ComponentProps<typeof CalendarOptions>> = {}) => {
    let tree!: Tree;
    TestRenderer.act(() => { tree = mount(<CalendarOptions onPickMonth={vi.fn()} {...props} />); });
    return tree;
  };
  it('keeps Google Agenda gated by its owner and waits for native dismissal', async () => {
    const onGoogleCalendar = vi.fn();
    const tree = mountOptions({ onGoogleCalendar });
    pressByAccessibilityLabel(tree, 'calendar.options');
    nativeSheet.dismiss.mockRejectedValueOnce(new Error('Dismissal rejected'));
    await TestRenderer.act(async () => { pressByAccessibilityLabel(tree, 'calendar.calendars.title'); await Promise.resolve(); });
    expect(onGoogleCalendar).not.toHaveBeenCalled();
    expect(tree.root.findAll((node) => node.type === Sheet)).toHaveLength(1);
    pressByAccessibilityLabel(tree, 'calendar.calendars.title');
    expect(onGoogleCalendar).not.toHaveBeenCalled();
    finishNativeDismissal(tree);
    expect(onGoogleCalendar).toHaveBeenCalledOnce();
  });
  it('disables Google Agenda when its owner supplies no action', () => {
    const tree = mountOptions();
    pressByAccessibilityLabel(tree, 'calendar.options');
    const google = tree.root.findAll((node) => node.type === 'Pressable' && node.props.accessibilityLabel === 'calendar.calendars.title')[0]!;
    expect(google.props.disabled).toBe(true);
    expect(google.props.accessibilityState.disabled).toBe(true);
  });
  it('opens the month picker after the menu is dismissed', () => {
    const onPickMonth = vi.fn();
    const tree = mountOptions({ onPickMonth });
    pressByAccessibilityLabel(tree, 'calendar.options');
    pressByAccessibilityLabel(tree, 'calendar.monthPicker');
    expect(onPickMonth).not.toHaveBeenCalled();
    finishNativeDismissal(tree);
    expect(onPickMonth).toHaveBeenCalledOnce();
  });
  it.each([360, 384, 412, 600].flatMap((width) => [en, ptBR].flatMap((words) => [1, 2].map((fontScale) => ({ width, words, fontScale })))))('keeps every option on one readable row at $width, scale $fontScale', ({ width, words, fontScale }) => {
    TestRenderer.act(() => { __setWindowDimensions({ width, height: 900, scale: 1, fontScale }); });
    translated.words = { 'calendar.options': words.calendar.options, 'calendar.showRecurringShort': words.calendar.showRecurringShort, 'calendar.calendars.title': words.calendar.calendars.title, 'calendar.legendTitle': words.calendar.legendTitle, 'calendar.monthPicker': words.calendar.monthPicker };
    const tree = mountOptions({ onGoogleCalendar: vi.fn() });
    pressByAccessibilityLabel(tree, words.calendar.options);
    const geometry = measureProfileRow(tree.toJSON(), width, fontScale);
    for (const label of [words.calendar.showRecurringShort, words.calendar.calendars.title, words.calendar.legendTitle, words.calendar.monthPicker]) {
      const text = geometry.texts.find((candidate) => candidate.label === label)!;
      expect(text, label).toBeDefined();
      expect(text.clipped).toBe(false);
      if (fontScale === 1) expect(text.lines).toBe(1);
      const control = geometry.controls.find((candidate) => candidate.labels.includes(label))!;
      expect(control.height).toBeGreaterThanOrEqual(50);
    }
  });
  it('closes the menu before changing the filter or opening the legend', () => {
    const tree = mountOptions({ onGoogleCalendar: vi.fn() });
    expect(hostTextValues(tree)).not.toContain('calendar.legend.loggable');
    pressByAccessibilityLabel(tree, 'calendar.options');
    const recurring = tree.root.findAll((node) => typeof node.type === 'string' && node.props.accessibilityLabel === 'calendar.showRecurringShort' && node.props.accessibilityState?.checked !== undefined)[0]!;
    expect(recurring.props.accessibilityState.checked).toBe(true);
    TestRenderer.act(() => recurring.props.onPress());
    expect(useUIStore.getState().calendarShowRecurring).toBe(false);
    pressByAccessibilityLabel(tree, 'calendar.legendTitle');
    expect(hostTextValues(tree)).not.toContain('calendar.legend.loggable');
    finishNativeDismissal(tree);
    expect(hostTextValues(tree)).toContain('calendar.legend.loggable');
    expect(tree.root.findAll((node) => node.type === Sheet)).toHaveLength(1);
  });
  it('titles the legend with the question and keeps the four marks', () => {
    translated.words = { 'calendar.options': en.calendar.options, 'calendar.legendTitle': en.calendar.legendTitle, 'calendar.legendQuestion': en.calendar.legendQuestion };
    const tree = mountOptions({ onGoogleCalendar: vi.fn() });
    pressByAccessibilityLabel(tree, en.calendar.options);
    pressByAccessibilityLabel(tree, en.calendar.legendTitle);
    finishNativeDismissal(tree);
    const texts = hostTextValues(tree);
    expect(texts).toContain(en.calendar.legendQuestion);
    for (const mark of ['full', 'partial', 'none', 'loggable']) expect(texts).toContain(`calendar.legend.${mark}`);
  });
});

describe("the month picker as one question (mobile)", () => {
  function pickerWords(words: typeof en) {
    return { 'calendar.monthPicker': words.calendar.monthPicker, 'calendar.monthPickerQuestion': words.calendar.monthPickerQuestion, 'dates.today': words.dates.today, 'dates.tomorrow': words.dates.tomorrow,
      'calendar.monthPickerLastMonth': words.calendar.monthPickerLastMonth, 'calendar.monthPickerTyped': words.calendar.monthPickerTyped,
      'calendar.monthPickerTypedPlaceholder': words.calendar.monthPickerTypedPlaceholder, 'calendar.monthPickerTypedSubmit': words.calendar.monthPickerTypedSubmit,
      'calendar.monthPickerTypedUnresolved': words.calendar.monthPickerTypedUnresolved, 'common.goBack': words.common.goBack, 'common.previous': words.common.previous, 'common.next': words.common.next };
  }
  function renderPicker(words: typeof en = en) {
    translated.words = pickerWords(words);
    const handlers = { onCurrentMonth: vi.fn(), onSelectMonth: vi.fn(), onSelectDate: vi.fn(), onClose: vi.fn() };
    let tree!: Tree;
    TestRenderer.act(() => { tree = mount(<CalendarPicker currentMonth={new Date(2026, 11, 1)} todayKey="2026-11-13" {...handlers} />); });
    return { tree, handlers };
  }
  function typeAndSubmit(tree: Tree, words: typeof en, phrase: string) {
    const field = tree.root.findAll((node) => typeof node.type === 'string' && node.props.accessibilityLabel === words.calendar.monthPickerTyped && typeof node.props.onChangeText === 'function')[0]!;
    TestRenderer.act(() => field.props.onChangeText(phrase));
    const action = tree.root.findAll((node) => typeof node.type === 'string' && typeof node.props.onPress === 'function'
      && node.findAll((child) => child.type === 'Text' && child.props.children === words.calendar.monthPickerTypedSubmit).length > 0).at(-1)!;
    TestRenderer.act(() => action.props.onPress());
  }
  it.each([en, ptBR])('shows the question as the title, the quick options and the free path', (words) => {
    const { tree } = renderPicker(words);
    const texts = hostTextValues(tree).flat();
    for (const line of words.calendar.monthPickerQuestion.split('|')) expect(texts).toContain(line);
    for (const word of [words.dates.today, words.dates.tomorrow, words.calendar.monthPickerLastMonth]) expect(texts).toContain(word);
    expect(tree.root.findAll((node) => node.props.testID === 'calendar-jump-question').length).toBeGreaterThan(0);
    expect(texts.map(String)).toContain('2026');
  });
  it.each([en, ptBR])('steps the year with the previous and next controls and picks the month of that year', (words) => {
    const { tree, handlers } = renderPicker(words);
    const pressable = (match: (props: Record<string, any>) => boolean) => tree.root.findAll((node) => typeof node.type === 'string' && typeof node.props.onPress === 'function' && match(node.props))[0]!;
    const years = () => hostTextValues(tree).flat().map(String);
    expect(years()).toContain('2026');
    TestRenderer.act(() => pressable((props) => props.accessibilityLabel === words.common.previous).props.onPress());
    expect(years()).toContain('2025');
    expect(years()).not.toContain('2026');
    for (let step = 0; step < 2; step++) TestRenderer.act(() => pressable((props) => props.accessibilityLabel === words.common.next).props.onPress());
    expect(years()).toContain('2027');
    TestRenderer.act(() => pressable((props) => props.accessibilityRole === 'radio' && /^jan/i.test(String(props.accessibilityLabel))).props.onPress());
    expect(handlers.onSelectMonth).toHaveBeenCalledWith(0, 2027);
  });
  it.each([360, 412, 1024])('gives each quick option a target of 44 or more inside the window of %i dp', (width) => {
    __setWindowDimensions({ width, height: 900, scale: 1, fontScale: 1 });
    const { tree } = renderPicker();
    const geometry = measureProfileRow(tree.toJSON(), width - 52, 1);
    for (const word of [en.dates.today, en.dates.tomorrow, en.calendar.monthPickerLastMonth]) {
      const option = geometry.controls.find((control) => control.labels.includes(word))!;
      expect(option, word).toBeDefined();
      expect(option.height).toBeGreaterThanOrEqual(44);
      expect(option.right).toBeLessThanOrEqual(width);
    }
  });
  it('answers Today, Tomorrow and Last month in one press each and leaves the page', () => {
    const today = renderPicker();
    pressByAccessibilityLabel(today.tree, en.dates.today);
    expect(today.handlers.onCurrentMonth).toHaveBeenCalledTimes(1);
    expect(today.handlers.onClose).toHaveBeenCalledTimes(1);
    const tomorrow = renderPicker();
    pressByAccessibilityLabel(tomorrow.tree, en.dates.tomorrow);
    expect(tomorrow.handlers.onSelectDate).toHaveBeenCalledWith('2026-11-14');
    const last = renderPicker();
    pressByAccessibilityLabel(last.tree, en.calendar.monthPickerLastMonth);
    expect(last.handlers.onSelectMonth).toHaveBeenCalledWith(9, 2026);
  });
  it('browses the year locally and reports the chosen month of that year', () => {
    const { tree, handlers } = renderPicker();
    pressByAccessibilityLabel(tree, en.common.next);
    expect(hostTextValues(tree).flat().map(String)).toContain('2027');
    expect(handlers.onSelectMonth).not.toHaveBeenCalled();
    pressByAccessibilityLabel(tree, 'Mar');
    expect(handlers.onSelectMonth).toHaveBeenCalledWith(2, 2027);
  });
  it.each([
    ['dia 20', '2026-12-20'],
    ['sexta, dia 20', '2027-08-20'],
  ])('selects the typed "%s"', (phrase, date) => {
    const { tree, handlers } = renderPicker(ptBR);
    typeAndSubmit(tree, ptBR, phrase);
    expect(handlers.onSelectDate).toHaveBeenCalledWith(date);
  });
  it('keeps the page open with one line of guidance when the text does not resolve', () => {
    const { tree, handlers } = renderPicker();
    typeAndSubmit(tree, en, 'whenever');
    expect(handlers.onClose).not.toHaveBeenCalled();
    expect(handlers.onSelectDate).not.toHaveBeenCalled();
    expect(hostTextValues(tree).flat()).toContain(en.calendar.monthPickerTypedUnresolved);
  });
});
