import { controlStyle, pressableStyle, seenPaint } from '@/__tests__/support/press-feedback'
import React from "react";
import { RepeatReminderSection } from "@/components/habits/habit-form-fields/repeat-reminder-section";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StyleSheet, type StyleProp, type TextStyle, type ViewStyle } from "react-native";
import { HABIT_REMINDER_PRESETS, buildCreateHabitRequest, buildEmptyHabitFormValues } from "@orbit/shared/utils";
import { createTokensV2, radius } from "@/lib/theme";
import { ReminderSection as OffsetEditor } from "@/components/habits/habit-form-fields/reminder-section";

function ReminderSection({ onToggleReminder, nested, ...props }: Parameters<typeof OffsetEditor>[0] & { onToggleReminder: () => void; nested?: boolean }) {
  const editor = <OffsetEditor {...props} />
  return nested ? editor : <RepeatReminderSection value={null} general={false} enabled={props.reminderEnabled} onToggle={onToggleReminder} onChange={vi.fn()}>{editor}</RepeatReminderSection>
}

const pushPermission = vi.hoisted(() => ({ status: "granted" }));
vi.mock("@/hooks/use-push-notifications", () => ({
  usePushNotifications: () => ({
    isSupported: true,
    permissionStatus: pushPermission.status,
    permissionCanAskAgain: true,
    requestPermissionOutcome: vi.fn(),
  }),
}));

afterEach(() => { pushPermission.status = "granted"; });

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: "en" },
  }),
}));

vi.mock("@/components/ui/bottom-sheet-app-text-input", () => ({
  BottomSheetAppTextInput: (props: Record<string, unknown>) =>
    React.createElement("TextInput", props),
}));

vi.mock("@/components/ui/switch", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/components/ui/switch")>(),
  Switch: (props: Record<string, unknown>) =>
    React.createElement("Switch", props),
}));

interface TestNode {
  type: unknown;
  props: Record<string, unknown>;
  findAll(predicate: (node: TestNode) => boolean): TestNode[];
}
interface TestTree {
  root: TestNode;
}
interface TestRendererApi {
  create(element: React.ReactNode): TestTree;
  act(callback: () => void): void;
}
const TestRenderer: TestRendererApi = require("react-test-renderer");

const tokens = createTokensV2();

function descendantText(node: TestNode): string | undefined {
  if (typeof node.props.accessibilityLabel === "string") return node.props.accessibilityLabel;
  const texts = node.findAll((child) => child.type === "Text");
  for (const text of texts) {
    if (typeof text.props.children === "string") return text.props.children;
  }
  return undefined;
}

function renderSection(overrides: {
  inline?: boolean;
  toggleLabel?: string;
  reminderTimes?: number[];
  reminderEnabled?: boolean;
  onReminderTimesChange?: (times: number[]) => void;
  scheduledReminderCount?: number;
  onValidationError?: (message: string) => void;
}) {
  const onReminderTimesChange = overrides.onReminderTimesChange ?? vi.fn();
  const onValidationError = overrides.onValidationError ?? vi.fn();
  let tree!: TestTree;
  TestRenderer.act(() => {
    tree = TestRenderer.create(
      <ReminderSection
        tokens={tokens}
        reminderEnabled={overrides.reminderEnabled ?? true}
        reminderTimes={overrides.reminderTimes ?? []}
        onReminderTimesChange={onReminderTimesChange}
        onToggleReminder={vi.fn()}
        reminderLabel={(minutes) => `${minutes}m`}
        scheduledReminderCount={overrides.scheduledReminderCount}
        onValidationError={onValidationError}
      />,
    );
  });
  return { tree, onReminderTimesChange, onValidationError };
}

function press(tree: TestTree, node: TestNode) {
  TestRenderer.act(() => {
    (node.props as { onPress: () => void }).onPress();
  });
}

function buttons(tree: TestTree): TestNode[] {
  return tree.root.findAll((node) => node.props.accessibilityRole === "button");
}

function chooseOption(tree: TestTree, label: string, option: string) {
  const trigger = tree.root.findAll((node) => typeof node.type === 'string' && node.props.role === 'combobox' && node.props.accessibilityLabel === label)[0]!
  press(tree, trigger)
  const choice = tree.root.findAll((node) => typeof node.type === 'string' && node.props.role === 'option' && node.props.accessibilityLabel === option)[0]!
  press(tree, choice)
}

describe("ReminderSection", () => {
  it("uses the form toggle label for both the visible title and switch in inline layout", () => {
    const { tree } = renderSection({ inline: true, toggleLabel: "habits.form.reminder", reminderEnabled: false });
    expect(tree.root.findAll((node) => node.type === "Text" && node.props.children === "habits.form.reminder")).toHaveLength(1);
    expect(tree.root.findAll((node) => node.type === "Pressable" && node.props.accessibilityRole === "switch")[0]?.props.accessibilityLabel).toBe("habits.form.reminder");
    expect(tree.root.findAll((node) => node.type === "Text" && node.props.children === "habits.form.reminders")).toHaveLength(0);
  });

  it("makes the blocked permission sentence one padded settings control", () => {
    pushPermission.status = "denied";
    const { tree } = renderSection({ reminderEnabled: true });
    const controls = tree.root.findAll((node) => node.type === "Pressable" && node.props.accessibilityLabel === "habits.form.reminderPermissionNeeded");
    expect(controls).toHaveLength(1);
    const control = controls[0]!;
    expect(control.props.accessibilityRole).toBe("button");
    expect(control.props.accessibilityHint).toBe("habits.form.reminderSettingsHint");
    const liveText = control.findAll((node) => node.type === "Text" && node.props.accessibilityLiveRegion === "polite");
    expect(liveText).toHaveLength(1);
    expect(liveText[0]!.props.children).toBe(control.props.accessibilityLabel);
    const resting = pressableStyle(control, false);
    const pressed = pressableStyle(control, true);
    expect(resting.minHeight).toBe(48);
    expect(pressed.backgroundColor).toBe(tokens.bgHover);
    expect(pressed.paddingHorizontal).toBeGreaterThanOrEqual(8);
    expect(pressed.paddingVertical).toBeGreaterThanOrEqual(4);
    TestRenderer.act(() => (control.props.onHoverIn as () => void)());
    const hovered = pressableStyle(control, false);
    expect(hovered).toMatchObject({ backgroundColor: tokens.bgHover, paddingHorizontal: 8, paddingVertical: 8 });
    TestRenderer.act(() => (control.props.onHoverOut as () => void)());
    TestRenderer.act(() => (control.props.onFocus as (event: object) => void)({}));
    expect(StyleSheet.flatten(control.findAll((node) => node.type === "View").at(-1)!.props.style as ViewStyle)).toMatchObject({ outlineWidth: 2, outlineOffset: -4, outlineColor: tokens.fg1 });
    TestRenderer.act(() => (control.props.onBlur as (event: object) => void)({}));
    expect(tree.root.findAll((node) => node.type === "Text" && node.props.children === "common.openSettings")).toHaveLength(0);
  });

  it("hides the reminder body while the toggle is off", () => {
    const { tree } = renderSection({
      reminderEnabled: false,
      reminderTimes: [60],
    });
    expect(
      tree.root.findAll((node) => descendantText(node) === "60m"),
    ).toHaveLength(0);
  });

  it("renders a chip per reminder time using the label formatter", () => {
    const { tree } = renderSection({ reminderTimes: [60, 30] });
    const textNodes = tree.root.findAll((node) => node.type === "Text");
    const chipTexts = textNodes.map((node) => node.props.children);
    expect(chipTexts).toContain("60m");
    expect(chipTexts).toContain("30m");
    const firstChipStyle = StyleSheet.flatten(
      textNodes.find((node) => node.props.children === "60m")!.props.style,
    ) as { color?: string };
    expect(firstChipStyle.color).toBe(tokens.fg1);
  });

  it("removes a reminder when multiple remain", () => {
    const { tree, onReminderTimesChange } = renderSection({
      reminderTimes: [60, 30],
    });
    const removeButtons = buttons(tree).filter(
      (node) => node.props.accessibilityLabel === "habits.form.removeReminder",
    );
    expect(removeButtons[0]!.props.disabled).toBe(false);
    (removeButtons[0]!.props.style as (state: { pressed: boolean }) => unknown)(
      { pressed: true },
    );
    (removeButtons[0]!.props.style as (state: { pressed: boolean }) => unknown)(
      { pressed: false },
    );
    press(tree, removeButtons[0]!);
    expect(onReminderTimesChange).toHaveBeenCalledWith([30]);
  });

  it("disables removal when only one reminder is left", () => {
    const { tree } = renderSection({ reminderTimes: [60] });
    const removeButton = buttons(tree).find(
      (node) => node.props.accessibilityLabel === "habits.form.removeReminder",
    );
    expect(removeButton!.props.disabled).toBe(true);
    (removeButton!.props.style as (state: { pressed: boolean }) => unknown)({
      pressed: true,
    });
    (removeButton!.props.style as (state: { pressed: boolean }) => unknown)({
      pressed: false,
    });
    expect(
      tree.root.findAll(
        (node) =>
          node.type === "Text" &&
          node.props.children === "habits.form.reminderLastRequired",
      ),
    ).toHaveLength(1);
  });

  it("adds a preset reminder and keeps the list sorted descending", () => {
    const { tree, onReminderTimesChange } = renderSection({
      reminderTimes: [],
    });
    const addButton = buttons(tree).find(
      (node) => descendantText(node) === "habits.form.reminderAdd",
    );
    press(tree, addButton!);
    const preset = HABIT_REMINDER_PRESETS[0];
    const presetButton = buttons(tree).find(
      (node) => descendantText(node) === preset.key,
    );
    (presetButton!.props.style as (state: { pressed: boolean }) => unknown)({
      pressed: true,
    });
    (presetButton!.props.style as (state: { pressed: boolean }) => unknown)({
      pressed: false,
    });
    press(tree, presetButton!);
    expect(onReminderTimesChange).toHaveBeenCalledWith([preset.value]);
  });

  it("converts a custom hours entry into minutes before adding", () => {
    const { tree, onReminderTimesChange } = renderSection({
      reminderTimes: [30],
    });
    press(
      tree,
      buttons(tree).find(
        (node) => descendantText(node) === "habits.form.reminderAdd",
      )!,
    );
    const custom = buttons(tree).find(
      (node) => descendantText(node) === "habits.form.reminderCustom",
    )!;
    (custom.props.style as (state: { pressed: boolean }) => unknown)({
      pressed: true,
    });
    (custom.props.style as (state: { pressed: boolean }) => unknown)({
      pressed: false,
    });
    press(tree, custom);
    const input = tree.root.findAll((node) => node.type === "TextInput")[0]!;
    expect(input.props.accessibilityLabel).toBe("habits.form.reminderCustomLabel");
    expect(input.props.placeholder).toBeUndefined();
    TestRenderer.act(() => {
      (input.props as { onChangeText: (value: string) => void }).onChangeText(
        "2",
      );
    });
    chooseOption(tree, 'habits.form.reminderCustomUnit', 'habits.form.reminderUnitHours')
    const confirm = buttons(tree).find(
      (node) => node.props.accessibilityLabel === "common.add",
    );
    expect(confirm!.props.hitSlop).toBe(2);
    const hitAreaParents = tree.root.findAll((node) => {
      if (node.type !== 'View' || !node.findAll((child) => child === confirm).length) return false;
      const bounds = StyleSheet.flatten(node.props.style) as ViewStyle | undefined;
      return typeof bounds?.minWidth === 'number' && bounds.minWidth >= 48
        && typeof bounds.minHeight === 'number' && bounds.minHeight >= 48
        && bounds.alignItems === 'center' && bounds.justifyContent === 'center';
    });
    expect(hitAreaParents).toHaveLength(1);
    const pressedAdd = seenPaint(confirm as never, true);
    expect(pressedAdd).toMatchObject({ minWidth: 44, minHeight: 44, borderRadius: radius.full, overflow: "hidden", backgroundColor: 'transparent' });
    (confirm!.props.style as (state: { pressed: boolean }) => unknown)({
      pressed: false,
    });
    press(tree, confirm!);
    expect(onReminderTimesChange).toHaveBeenCalledWith([120, 30]);
  });

  it("ignores a non-positive custom entry", () => {
    const { tree, onReminderTimesChange } = renderSection({
      reminderTimes: [30],
    });
    press(
      tree,
      buttons(tree).find(
        (node) => descendantText(node) === "habits.form.reminderAdd",
      )!,
    );
    press(
      tree,
      buttons(tree).find(
        (node) => descendantText(node) === "habits.form.reminderCustom",
      )!,
    );
    const input = tree.root.findAll((node) => node.type === "TextInput")[0]!;
    TestRenderer.act(() => {
      (input.props as { onChangeText: (value: string) => void }).onChangeText(
        "0",
      );
    });
    const confirm = buttons(tree).find(
      (node) => node.props.accessibilityLabel === "common.add",
    );
    press(tree, confirm!);
    expect(onReminderTimesChange).not.toHaveBeenCalled();
  });

  it("rings the custom offset field with the control border at rest and the primary ring while focused", async () => {
    const { BottomSheetAppTextInput } = await vi.importActual<typeof import("@/components/ui/bottom-sheet-app-text-input")>("@/components/ui/bottom-sheet-app-text-input");
    const { tree } = renderSection({ reminderTimes: [30] });
    press(tree, buttons(tree).find((node) => descendantText(node) === "habits.form.reminderAdd")!);
    press(tree, buttons(tree).find((node) => descendantText(node) === "habits.form.reminderCustom")!);
    const ownerProps = tree.root.findAll((node) => node.type === "TextInput")[0]!.props;
    let field!: TestTree;
    TestRenderer.act(() => {
      field = TestRenderer.create(<BottomSheetAppTextInput {...ownerProps} />);
    });
    const host = () => field.root.findAll((node) => node.type === "TextInput")[0]!;
    expect(StyleSheet.flatten(host().props.style as StyleProp<TextStyle>)).toMatchObject({ borderWidth: 1, borderColor: tokens.borderControl });
    TestRenderer.act(() => {
      (host().props.onFocus as (event: unknown) => void)({});
    });
    expect(StyleSheet.flatten(host().props.style as StyleProp<TextStyle>)).toMatchObject({ borderWidth: 2, borderColor: tokens.primary });
  });

  it("does not add a duplicate custom reminder", () => {
    const { tree, onReminderTimesChange } = renderSection({
      reminderTimes: [30],
    });
    press(
      tree,
      buttons(tree).find(
        (node) => descendantText(node) === "habits.form.reminderAdd",
      )!,
    );
    press(
      tree,
      buttons(tree).find(
        (node) => descendantText(node) === "habits.form.reminderCustom",
      )!,
    );
    const input = tree.root.findAll((node) => node.type === "TextInput")[0]!;
    TestRenderer.act(() => {
      (input.props as { onChangeText: (value: string) => void }).onChangeText(
        "30",
      );
    });
    const confirm = buttons(tree).find(
      (node) => node.props.accessibilityLabel === "common.add",
    );
    press(tree, confirm!);
    expect(onReminderTimesChange).not.toHaveBeenCalled();
  });

  it('adds an after-due choice to the relative request', () => {
    const { tree, onReminderTimesChange } = renderSection({ reminderTimes: [15] })
    press(tree, buttons(tree).find((node) => descendantText(node) === 'habits.form.reminderAdd')!)
    press(tree, buttons(tree).find((node) => descendantText(node) === 'habits.form.reminder15minAfter')!)
    expect(onReminderTimesChange).toHaveBeenCalledWith([15, -15])
    const form = { ...buildEmptyHabitFormValues('2025-03-10'), dueTime: '09:00', reminderEnabled: true }
    const request = buildCreateHabitRequest(form, [15, -15], [], [], [])
    expect(request.relativeReminders).toEqual([{ minutesBefore: 15 }, { minutesBefore: -15 }])
  })

  it('saves a custom after-due reminder as a signed offset', () => {
    const { tree, onReminderTimesChange } = renderSection({ reminderTimes: [15] })
    press(tree, buttons(tree).find((node) => descendantText(node) === 'habits.form.reminderAdd')!)
    press(tree, buttons(tree).find((node) => descendantText(node) === 'habits.form.reminderCustom')!)
    chooseOption(tree, 'habits.form.reminderDirection', 'habits.form.reminderAfter')
    const input = tree.root.findAll((node) => node.type === 'TextInput')[0]!
    TestRenderer.act(() => {
      ;(input.props as { onChangeText: (value: string) => void }).onChangeText('30')
    })
    press(tree, buttons(tree).find((node) => node.props.accessibilityLabel === 'common.add')!)
    expect(onReminderTimesChange).toHaveBeenCalledWith([15, -30])
  })

  it('rejects an after-due offset beyond the allowed range', () => {
    const { tree, onReminderTimesChange, onValidationError } = renderSection({ reminderTimes: [15] })
    press(tree, buttons(tree).find((node) => descendantText(node) === 'habits.form.reminderAdd')!)
    press(tree, buttons(tree).find((node) => descendantText(node) === 'habits.form.reminderCustom')!)
    chooseOption(tree, 'habits.form.reminderDirection', 'habits.form.reminderAfter')
    const input = tree.root.findAll((node) => node.type === 'TextInput')[0]!
    TestRenderer.act(() => {
      ;(input.props as { onChangeText: (value: string) => void }).onChangeText('1440')
    })
    press(tree, buttons(tree).find((node) => node.props.accessibilityLabel === 'common.add')!)
    expect(onValidationError).toHaveBeenCalledWith('habits.form.invalidRelativeReminder')
    expect(onReminderTimesChange).not.toHaveBeenCalled()
  })

  it('shows the shared limit instead of offering a preset when full', () => {
    const { tree, onReminderTimesChange } = renderSection({
      reminderTimes: Array.from({ length: 14 }, (_, index) => index + 1),
      scheduledReminderCount: 1,
    })
    expect(tree.root.findAll((node) => node.type === 'Text' && node.props.children === 'habits.form.relativeReminderMax')).toHaveLength(1)
    expect(buttons(tree).find((node) => descendantText(node) === 'habits.form.reminderAdd')).toBeUndefined()
    expect(onReminderTimesChange).not.toHaveBeenCalled()
  })

  it('shows the shared limit instead of offering a custom offset when full', () => {
    const { tree, onReminderTimesChange } = renderSection({
      reminderTimes: [15],
      scheduledReminderCount: 14,
    })
    expect(tree.root.findAll((node) => node.type === 'Text' && node.props.children === 'habits.form.relativeReminderMax')).toHaveLength(1)
    expect(buttons(tree).find((node) => descendantText(node) === 'habits.form.reminderAdd')).toBeUndefined()
    expect(onReminderTimesChange).not.toHaveBeenCalled()
  })
});

it('fills reminder removal, add, custom units, directions, and commit', () => {
  const { tree } = renderSection({ reminderTimes: [60, 30] });
  const remove = buttons(tree).find((node) => node.props.accessibilityLabel === 'habits.form.removeReminder')!;
  const style = remove.props.style as (state: { pressed: boolean }) => unknown;
  expect(StyleSheet.flatten(style({ pressed: true }))).toMatchObject({ backgroundColor: tokens.bgHover, borderRadius: 999, overflow: 'hidden' });
  const pressText = (text: string) => press(tree, buttons(tree).find((node) => descendantText(node) === text)!);
  const add = buttons(tree).find((node) => descendantText(node) === 'habits.form.reminderAdd')!;
  const content = () => add.findAll((node) => node.type === 'View' && node.props['data-slot'] === 'list-row-content')[0]!;
  const rest = StyleSheet.flatten(content().props.style as import('react-native').ViewStyle).transform;
  TestRenderer.act(() => (add.props.onPressIn as () => void)());
  const down = StyleSheet.flatten(content().props.style as import('react-native').ViewStyle).transform;
  TestRenderer.act(() => (add.props.onPressOut as () => void)());
  expect(rest).toEqual([{ scale: 1 }]);
  expect(down).toEqual([{ scale: expect.any(Number) }]);
  pressText('habits.form.reminderAdd');
  pressText('habits.form.reminderCustom');
  for (const label of ['habits.form.reminderCustomUnit', 'habits.form.reminderDirection']) {
    const control = () => tree.root.findAll((node) => typeof node.type === 'string' && node.props.role === 'combobox' && node.props.accessibilityLabel === label)[0]!
    const fill = () => StyleSheet.flatten(control().findAll((node) => node.type === 'View' && node.props['data-slot'] === 'chevron-held')[0]!.props.style as StyleProp<ViewStyle>)
    expect(controlStyle(control() as never)).toMatchObject({ borderBottomWidth: 1.5, minHeight: 48 })
    expect(fill().opacity).toBe(0)
    TestRenderer.act(() => (control().props.onPressIn as () => void)())
    expect(fill().opacity).toBe(1)
    TestRenderer.act(() => (control().props.onPressOut as () => void)())
  }
  const addPill = buttons(tree).find((node) => node.props.accessibilityLabel === 'common.add')!;
  expect(seenPaint(addPill as never, true)).toMatchObject({ backgroundColor: 'transparent', borderRadius: radius.full, overflow: 'hidden' });
  expect(seenPaint(addPill as never, false)).toMatchObject({ backgroundColor: 'transparent', borderRadius: radius.full });
});

it('opens the unit select from the edited custom reminder on the first press', () => {
  const { tree } = renderSection({ reminderTimes: [15] })
  press(tree, buttons(tree).find((node) => descendantText(node) === 'habits.form.reminderAdd')!)
  press(tree, buttons(tree).find((node) => descendantText(node) === 'habits.form.reminderCustom')!)
  const input = tree.root.findAll((node) => node.type === 'TextInput')[0]!
  TestRenderer.act(() => (input.props.onChangeText as (value: string) => void)('2'))
  const trigger = tree.root.findAll((node) => typeof node.type === 'string' && node.props.role === 'combobox' && node.props.accessibilityLabel === 'habits.form.reminderCustomUnit')[0]
  expect(trigger).toBeDefined()
  expect(trigger!.props.accessibilityValue).toEqual({ text: 'habits.form.reminderUnitMin' })
  press(tree, trigger!)
  const hours = tree.root.findAll((node) => typeof node.type === 'string' && node.props.role === 'option' && node.props.accessibilityLabel === 'habits.form.reminderUnitHours')
  expect(hours).toHaveLength(1)
  expect(hours[0]!.props.focusable).toBe(true)
})
