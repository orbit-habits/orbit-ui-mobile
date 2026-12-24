import { controlStyle } from '@/__tests__/support/press-feedback'
import React from "react";
import { StyleSheet } from "react-native";
import { describe, expect, it, vi } from "vitest";
import { HabitScheduleCorrections } from "@/components/habits/habit-form-fields/habit-understanding";

vi.mock("@/lib/use-app-theme", () => ({
  useAppTheme: () => ({ currentScheme: "orange", currentTheme: "light" }),
}));

interface TestNode {
  type: unknown;
  props: Record<string, unknown>;
  parent: TestNode | null;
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

const labels = {
  field: "Describe the habit",
  placeholder: "Run every weekday",
  understood: "Orbit understood",
  unresolved: "Choose a schedule",
  days: "Active days",
  less: "Less often",
  more: "More often",
  count: (count: number) => `${count === 1 ? "time" : "times"} a week`,
  repeat: (count: number) => count === 1 ? "Every week" : `Every ${count} weeks`,
  repeatLess: "Repeat less often",
  repeatMore: "Repeat more often",
  proposed: "Proposed by Orbit",
};

function renderCorrections(
  overrides: Partial<React.ComponentProps<typeof HabitScheduleCorrections>> = {},
) {
  const props: React.ComponentProps<typeof HabitScheduleCorrections> = {
    days: [],
    dayOptions: [
      { value: "Monday", label: "S", accessibleLabel: "Segunda-feira" },
      { value: "Tuesday", label: "T", accessibleLabel: "Terça-feira" },
    ],
    quantity: 1,
    showCount: false,
    onToggleDay: vi.fn(),
    onQuantityChange: vi.fn(),
    labels,
    ...overrides,
  };
  let tree!: TestTree;
  TestRenderer.act(() => {
    tree = TestRenderer.create(<HabitScheduleCorrections {...props} />);
  });
  return { tree, props };
}

function button(tree: TestTree, label: string): TestNode {
  return tree.root.findAll(
    (node) =>
      node.props.accessibilityRole === "button" &&
      node.props.accessibilityLabel === label,
  )[0]!;
}

function daySelected(tree: TestTree, label: string): boolean {
  return (button(tree, label).props.accessibilityState as { selected: boolean }).selected;
}

describe("HabitScheduleCorrections mobile", () => {
  it("shows every weekday selected for a daily phrase", () => {
    const dayOptions = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]
      .map((value) => ({ value, label: value.slice(0, 3), accessibleLabel: value }));
    const { tree, props } = renderCorrections({ days: [], dayOptions, daily: true });

    expect(dayOptions.every((day) => daySelected(tree, day.value))).toBe(true);
    const sixDays = dayOptions.map((day) => day.value).filter((day) => day !== "Monday");
    TestRenderer.act(() => tree.update(<HabitScheduleCorrections {...props} days={sixDays} daily={false} />));
    expect(daySelected(tree, "Monday")).toBe(false);
    expect(dayOptions.slice(1).every((day) => daySelected(tree, day.value))).toBe(true);
    TestRenderer.act(() => tree.update(<HabitScheduleCorrections {...props} days={[]} daily />));
    expect(dayOptions.every((day) => daySelected(tree, day.value))).toBe(true);
  });

  it("selects the chosen weekday, toggles it by press and leaves the quantity alone", () => {
    const { tree, props } = renderCorrections({ days: ["Monday"], quantity: 3, showCount: true });
    expect(button(tree, "Segunda-feira").props.accessibilityState).toEqual({ selected: true });
    expect(button(tree, "Terça-feira").props.accessibilityState).toEqual({ selected: false });
    TestRenderer.act(() => { (button(tree, "Segunda-feira").props.onPress as () => void)(); });
    expect(props.onToggleDay).toHaveBeenCalledWith("Monday");
    expect(props.onQuantityChange).not.toHaveBeenCalled();
    expect(tree.root.findAll((node) => node.type === "Text" && node.props.children === labels.count(3))).toHaveLength(1);
  });

  it("keeps the weekly quantity positive without imposing a ceiling", () => {
    const lower = renderCorrections({ quantity: 1, showCount: true });
    TestRenderer.act(() => { (button(lower.tree, labels.less).props.onPress as () => void)(); });
    expect(lower.props.onQuantityChange).toHaveBeenCalledWith(1);

    const upper = renderCorrections({ quantity: 7, showCount: true });
    TestRenderer.act(() => { (button(upper.tree, labels.more).props.onPress as () => void)(); });
    expect(upper.props.onQuantityChange).toHaveBeenCalledWith(8);
  });

  it("locks the weekdays and the quantity controls of a locked schedule", () => {
    const { tree, props } = renderCorrections({ days: ["Monday"], showCount: true, scheduleLocked: true });
    for (const label of ["Segunda-feira", labels.less, labels.more]) expect(button(tree, label).props.disabled).toBe(true);
    expect(props.onToggleDay).not.toHaveBeenCalled();
  });

  it("hides the whole correction block when told to", () => {
    const { tree } = renderCorrections({ hidden: true, showCount: true });
    expect(tree.root.findAll((node) => node.props.accessibilityRole === "button")).toHaveLength(0);
  });
});

describe("schedule press feedback", () => {
  it("scales the weekday face when pressed, and fills no control", () => {
    const { tree } = renderCorrections({ days: ["Monday"] });
    for (const label of ["Segunda-feira", "Terça-feira"]) {
      const target = () => tree.root.findAll((node) => node.props.accessibilityLabel === label && typeof node.props.onPressIn === 'function')[0]!;
      const rest = StyleSheet.flatten(controlStyle(target() as never));
      expect(rest.minHeight ?? rest.height).toBeGreaterThanOrEqual(44);
      TestRenderer.act(() => (target().props.onPressIn as () => void)());
      const held = StyleSheet.flatten(controlStyle(target() as never));
      expect((held.transform as { scale: number }[])[0]!.scale).toBeLessThan(1);
      expect(held.backgroundColor).toBe(rest.backgroundColor);
      TestRenderer.act(() => (target().props.onPressOut as () => void)());
    }
  });

  it("scales both quantity controls in flexible mode", () => {
    const { tree } = renderCorrections({ quantity: 2, showCount: true });
    for (const label of [labels.less, labels.more]) {
      const target = () => tree.root.findAll((node) => node.props.accessibilityLabel === label && typeof node.props.onPressIn === 'function')[0]!;
      TestRenderer.act(() => (target().props.onPressIn as () => void)());
      expect((controlStyle(target() as never).transform as { scale: number }[])[0]!.scale).toBeLessThan(1);
      TestRenderer.act(() => (target().props.onPressOut as () => void)());
      expect(controlStyle(target() as never).transform).toEqual([{ scale: 1 }]);
    }
  });
});
