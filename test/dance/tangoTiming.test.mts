import { test } from "node:test";
import assert from "node:assert/strict";

import {
  footTravelSpans,
  poseAtBeat,
  stepActionShare,
  stepBodyProgress,
  DEFAULT_TANGO_TIMING,
} from "../../src/libs/dance/fold.mts";
import type { DanceStep, Figure } from "../../src/libs/dance/step.mts";

function close(actual: number, expected: number, epsilon = 1e-9) {
  assert.ok(
    Math.abs(actual - expected) < epsilon,
    `expected ${actual} to be close to ${expected}`,
  );
}

/** The lead steps 0.3 m to the side on a slow (beat 1), turning 90°
 *  right, then closes his right on a quick (beat 2). The follow stands. */
function sideAndClose(style: string): Figure {
  const step = (
    fields: Pick<DanceStep, "id" | "foot" | "beat" | "duration"> &
      Partial<DanceStep>,
  ): DanceStep => ({
    partner: "lead",
    movement: { type: "straight", direction: 90, distance: 0.3 },
    contact: "floor",
    weight: 1,
    orientation: 90,
    rise: 0,
    ...fields,
  });
  return {
    id: "side-and-close",
    name: "Side and close",
    style,
    timeSignature: { beatsPerMeasure: 2, beatUnit: 4 },
    startPose: {
      lead: {
        left: { position: { x: -0.1, y: 0 }, weight: 0 },
        right: { position: { x: 0.1, y: 0 }, weight: 1 },
        orientation: 0,
        rise: 0,
      },
      follow: {
        left: { position: { x: 0.1, y: 0.4 }, weight: 0.5 },
        right: { position: { x: -0.1, y: 0.4 }, weight: 0.5 },
        orientation: 180,
        rise: 0,
      },
    },
    endPose: {
      lead: {
        left: { position: { x: 0.2, y: 0 }, weight: 0 },
        right: { position: { x: 0.2, y: -0.1 }, weight: 1 },
        orientation: 90,
        rise: 0,
      },
      follow: {
        left: { position: { x: 0.1, y: 0.4 }, weight: 0.5 },
        right: { position: { x: -0.1, y: 0.4 }, weight: 0.5 },
        orientation: 180,
        rise: 0,
      },
    },
    steps: [
      step({ id: "1", foot: "left", beat: 1, duration: 1 }),
      step({
        id: "2",
        foot: "right",
        beat: 2,
        duration: 0.5,
        movement: { type: "straight", direction: 180, distance: 0.1 },
        earlySetOff: false,
      }),
    ],
  };
}

test("stepActionShare: a tango slow acts over half its count and a quick over three quarters; other styles over all of it", () => {
  close(stepActionShare("tango", 1), 1 / 2);
  close(stepActionShare("tango", 0.5), 3 / 4);
  close(stepActionShare("tango", 0.25), 1);
  close(stepActionShare("waltz", 1), 1);
  close(stepActionShare("argentine tango", 1), 1);
});

test("poseAtBeat: a tango step's foot and turn arrive by half way through a slow; the body settles a little later, then holds", () => {
  const figure = sideAndClose("tango");
  const quarter = poseAtBeat(figure, 0.25).lead;
  close(quarter.left.position.x, 0.05);
  close(quarter.orientation, 45);
  // The body follows a little behind the foot, slowing as it arrives.
  close(quarter.left.weight, stepBodyProgress("tango", 0.25, 1));
  assert.ok(quarter.left.weight > 0.4 && quarter.left.weight < 0.5);
  const half = poseAtBeat(figure, 0.5).lead;
  close(half.left.position.x, 0.2);
  close(half.orientation, 90);
  assert.ok(half.left.weight > 0.75 && half.left.weight < 1);
  // Settled by half the count plus the default soft arrival of the rest.
  const settled = 0.5 + DEFAULT_TANGO_TIMING.softArrival * 0.5;
  for (const beat of [settled, 0.75, 0.99]) {
    const held = poseAtBeat(figure, beat).lead;
    close(held.left.position.x, 0.2);
    close(held.left.weight, 1);
    close(held.orientation, 90);
  }
});

test("stepBodyProgress: settles smoothly, never moving back, and outside tango follows the count", () => {
  let before = 0;
  for (let i = 1; i <= 100; i++) {
    const now = stepBodyProgress("tango", i / 100, 1);
    assert.ok(now >= before - 1e-12 && now <= 1);
    before = now;
  }
  close(stepBodyProgress("tango", 0, 1), 0);
  close(stepBodyProgress("waltz", 0.3, 1), 0.3);
  close(stepBodyProgress("argentine tango", 0.3, 1), 0.3);
});

test("poseAtBeat: the same step in waltz takes its whole count", () => {
  const half = poseAtBeat(sideAndClose("waltz"), 0.5).lead;
  close(half.left.position.x, 0.05);
  close(half.left.weight, 0.5);
  close(half.orientation, 45);
});

test("footTravelSpans: a tango step's foot travels over its action, not its whole count", () => {
  const [slow, quick] = footTravelSpans(sideAndClose("tango"));
  close(slow.from, 0);
  close(slow.to, 0.5);
  close(quick.from, 1);
  close(quick.to, 1.375);
});

test("poseAtBeat: other tango timings are the viewer's choice, and don't disturb the default", () => {
  const figure = sideAndClose("tango");
  // A slow taking its whole count, with no soft arrival: an even glide.
  const even = { slowShare: 1, softArrival: 0, softTurn: 0 };
  const half = poseAtBeat(figure, 0.5, { tangoTiming: even }).lead;
  close(half.left.position.x, 0.05);
  close(half.left.weight, 0.5);
  close(half.orientation, 45);
  close(footTravelSpans(figure, even)[0].to, 1);
  // A softened turn is still turning when the foot lands.
  const soft = { ...DEFAULT_TANGO_TIMING, softTurn: 0.5 };
  const landed = poseAtBeat(figure, 0.5, { tangoTiming: soft }).lead;
  close(landed.left.position.x, 0.2);
  assert.ok(landed.orientation > 45 && landed.orientation < 90);
  // The default is unchanged by the others (timing is cached per setting).
  close(poseAtBeat(figure, 0.5).lead.orientation, 90);
  close(footTravelSpans(figure)[0].to, 0.5);
});

test("poseAtBeat: a smooth tango step moves evenly through its count, whatever the viewer's timing", () => {
  const plain = sideAndClose("tango");
  const figure: Figure = {
    ...plain,
    steps: plain.steps.map((step, index) =>
      index === 0 ? { ...step, smooth: true as const } : step,
    ),
  };
  const sharp = { slowShare: 0.5, softArrival: 0, softTurn: 0 };
  for (const options of [{}, { tangoTiming: sharp }]) {
    const half = poseAtBeat(figure, 0.5, options).lead;
    close(half.left.position.x, 0.05);
    close(half.left.weight, 0.5);
    close(half.orientation, 45);
    // Still turning, at the same rate, until the count ends.
    close(poseAtBeat(figure, 0.75, options).lead.orientation, 67.5);
    close(footTravelSpans(figure, options.tangoTiming)[0].to, 1);
  }
  // The step after it, not smooth, keeps the staccato.
  close(footTravelSpans(figure)[1].to, 1.375);
});
