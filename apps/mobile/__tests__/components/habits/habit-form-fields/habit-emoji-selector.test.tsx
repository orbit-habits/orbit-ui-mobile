import { controlStyle, expectPressFill, pressableStyle } from '../../../support/press-feedback'
import React from "react";
import type { ViewStyle } from "react-native";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { HABIT_EMOJI_CATEGORIES } from "@orbit/shared/utils";
import { HabitEmojiSelector } from "@/components/habits/habit-form-fields/habit-emoji-selector";
import { createStyles } from "@/components/habits/habit-form-fields/styles";
import { createTokensV2, radius } from "@/lib/theme";

vi.mock("@/lib/use-app-theme", () => ({ useAppTheme: () => ({ currentScheme: "orange", currentTheme: "light" }) }));

const mockCloseSheet = vi.hoisted(() =>
  vi.fn((afterClose?: () => void) => afterClose?.()),
);

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

vi.mock("@/components/ui/sheet", () => ({
  Sheet: (props: Record<string, unknown>) =>
    React.createElement(
      "Sheet",
      props,
      props.headerAccessory as React.ReactNode,
      props.children as React.ReactNode,
    ),
  useSheetHost: () => ({
    sheetRef: { current: null },
    closeSheet: mockCloseSheet,
  }),
}));

vi.mock("@/components/ui/bottom-sheet-app-text-input", () => ({
  BottomSheetAppTextInput: (props: Record<string, unknown>) =>
    React.createElement("TextInput", props),
}));

interface TestNode {
  type: unknown;
  props: Record<string, unknown>;
  findAll(predicate: (node: TestNode) => boolean): TestNode[];
}

interface TestTree {
  root: TestNode;
  update(element: React.ReactNode): void;
}

interface TestRendererApi {
  create(element: React.ReactNode): TestTree;
  act(callback: () => void): void;
}

const TestRenderer: TestRendererApi = require("react-test-renderer");
const tokens = createTokensV2();
const styles = createStyles(tokens);
const firstCategory = HABIT_EMOJI_CATEGORIES[0]!;
const firstEmoji = firstCategory.emojis[0]!;

function press(node: TestNode) {
  TestRenderer.act(() => {
    (node.props.onPress as () => void)();
  });
}

function renderedPressScale(tree: TestTree, label: string) {
  const host = () => tree.root.findAll((node) => typeof node.type === "string" && node.props.accessibilityRole === "button" && node.props.accessibilityLabel === label)[0]!;
  const scale = () => (controlStyle(host()) as ViewStyle).transform;
  const rest = scale();
  TestRenderer.act(() => { (host().props.onPressIn as () => void)(); });
  const held = scale();
  TestRenderer.act(() => { (host().props.onPressOut as () => void)(); });
  return { rest, held };
}

const EASED_PRESS = { rest: [{ scale: 1 }], held: [{ scale: 0.96 }] };

function button(tree: TestTree, label: string): TestNode {
  return tree.root.findAll(
    (node) =>
      node.props.accessibilityRole === "button" &&
      node.props.accessibilityLabel === label,
  )[0]!;
}

function resolvedStyle(node: TestNode, pressed: boolean): unknown[] {
  const style = node.props.style;
  return typeof style === 'function' ? (style as (state: { pressed: boolean }) => unknown[])({ pressed }) : [pressableStyle(node, pressed)];
}

function renderSelector(
  selectedEmoji = "",
  onSelect = vi.fn(),
) {
  let tree!: TestTree;
  TestRenderer.act(() => {
    tree = TestRenderer.create(
      <HabitEmojiSelector
        selectedEmoji={selectedEmoji}
        styles={styles}
        onSelect={onSelect}
      />,
    );
  });
  return { tree, onSelect };
}

describe("HabitEmojiSelector mobile", () => {
  beforeEach(() => {
    mockCloseSheet.mockClear();
  });

  it.each([false, true])('names the pill and tells a screen reader about a proposal: %s', proposed => {
    let tree!: TestTree;
    TestRenderer.act(() => {
      tree = TestRenderer.create(<HabitEmojiSelector selectedEmoji="🏃" proposed={proposed} styles={styles} onSelect={vi.fn()} />);
    });
    expect(button(tree, 'habits.form.emojiOpenPicker').props.accessibilityHint).toBe(proposed ? 'habits.form.proposedByAstra' : undefined);
    expect(tree.root.findAll(node => node.type === 'Text' && node.props.children === '🏃')).toHaveLength(1);
  });

  it("filters, clears, and toggles a category in the picker", () => {
    const { tree } = renderSelector();
    const opener = button(tree, "habits.form.emojiOpenPicker");
    press(opener);

    const search = tree.root.findAll((node) => node.type === "TextInput")[0]!;
    TestRenderer.act(() => {
      (search.props.onChangeText as (value: string) => void)(
        "not-an-emoji-query",
      );
    });
    expect(
      tree.root.findAll(
        (node) =>
          node.type === "Text" &&
          node.props.children === "habits.form.emojiPickerEmpty",
      ),
    ).toHaveLength(1);
    press(button(tree, "habits.form.emojiClearSearch"));
    expect(search.props.value).toBe("");

    const category = button(tree, firstCategory.labelKey);
    expect(renderedPressScale(tree, firstCategory.labelKey)).toEqual(EASED_PRESS);
    press(category);
    expect(category.props.accessibilityState).toEqual({ selected: true });
    expect(resolvedStyle(category, false).at(-1)).toBeNull();
    press(category);
    expect(category.props.accessibilityState).toEqual({ selected: false });

    const sheet = tree.root.findAll((node) => node.type === "Sheet")[0]!;
    TestRenderer.act(() => {
      (sheet.props.onClose as () => void)();
    });
    expect(tree.root.findAll((node) => node.type === "Sheet")).toHaveLength(0);
  });

  it("selects and removes emoji values after the sheet closes", () => {
    const selection = renderSelector();
    press(button(selection.tree, "habits.form.emojiOpenPicker"));
    press(button(selection.tree, `habits.form.emoji: ${firstEmoji}`));
    expect(selection.onSelect).toHaveBeenCalledWith(firstEmoji);

    const removal = renderSelector(firstEmoji);
    press(button(removal.tree, "habits.form.emojiOpenPicker"));
    const selectedOption = button(
      removal.tree,
      `habits.form.emoji: ${firstEmoji}`,
    );
    expect(selectedOption.props.accessibilityState).toEqual({ selected: true });
    expect(renderedPressScale(removal.tree, `habits.form.emoji: ${firstEmoji}`)).toEqual(EASED_PRESS);
    expect(resolvedStyle(selectedOption, false).at(-1)).toBeNull();
    const remove = button(removal.tree, "habits.form.emojiRemove");
    expect(renderedPressScale(removal.tree, "habits.form.emojiRemove")).toEqual(EASED_PRESS);
    expect(resolvedStyle(remove, false).at(-1)).toBeNull();
    press(remove);
    expect(removal.onSelect).toHaveBeenCalledWith("");
    expect(mockCloseSheet).toHaveBeenCalledTimes(1);
  });
});

it('fills the picker controls, selected and idle options, and clear search', () => {
  const { tree } = renderSelector(firstEmoji);
    press(button(tree, 'habits.form.emojiOpenPicker'));
  expectPressFill(tree, 'habits.form.emojiRemove', tokens.bgHover, 999);
  expectPressFill(tree, firstCategory.labelKey, tokens.bgHover, radius.full);
  press(button(tree, firstCategory.labelKey));
  expectPressFill(tree, firstCategory.labelKey, tokens.bgHover, radius.full);
  expectPressFill(tree, `habits.form.emoji: ${firstEmoji}`, tokens.bgHover, 12);
  expectPressFill(tree, `habits.form.emoji: ${firstCategory.emojis[1]!}`, tokens.bgHover, 12);
  const search = tree.root.findAll((node) => node.type === 'TextInput')[0]!;
  TestRenderer.act(() => (search.props.onChangeText as (value: string) => void)('run'));
  expectPressFill(tree, 'habits.form.emojiClearSearch', tokens.bgHover, 999);
});
