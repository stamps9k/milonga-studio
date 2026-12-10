import { test } from "node:test";
import assert from "node:assert/strict";
import {
  parseYouTubeSong,
  youtubeEmbedURL,
} from "../../src/libs/browser/youtube.mts";

const videoId = "M7lc1UVf-VE";

test("YouTube links accept video, music, short and embed links with timestamps", () => {
  for (const [link, seconds] of [
    [` https://www.youtube.com/watch?v=${videoId}&t=90 `, 90],
    [`https://music.youtube.com/watch?v=${videoId}&list=album`, 0],
    [`youtu.be/${videoId}?t=1m30s`, 90],
    [`https://m.youtube.com/watch?v=${videoId}#t=1h2m3s`, 3723],
    [`https://youtube.com/embed/${videoId}?start=42`, 42],
    [`https://youtube.com/shorts/${videoId}`, 0],
    [`https://www.youtube.com/live/${videoId}`, 0],
  ] as const) {
    assert.deepEqual(parseYouTubeSong(link), {
      videoId,
      startSeconds: seconds,
    });
  }
});

test("YouTube links reject foreign hosts, unsafe schemes, missing videos and invalid timestamps", () => {
  for (const link of [
    "",
    "not a link",
    `https://youtube.com.evil.test/watch?v=${videoId}`,
    `https://evil.test/youtube.com/watch?v=${videoId}`,
    `https://youtube.com@evil.test/watch?v=${videoId}`,
    `https://user:password@youtube.com/watch?v=${videoId}`,
    `ftp://youtube.com/watch?v=${videoId}`,
    "javascript:alert(1)",
    `https://youtube.com:444/watch?v=${videoId}`,
    "https://youtube.com/playlist?list=album",
    "https://youtu.be/invalid",
    `https://youtube.com/watch?v=${videoId}&t=-1`,
    `https://youtube.com/watch?v=${videoId}&t=tomorrow`,
    `https://youtube.com/watch?v=${videoId}&t=9999999999999999`,
    `https://youtube.com/watch?v=${videoId}&t=`,
  ])
    assert.throws(() => parseYouTubeSong(link), Error, link);
});

test("embeds use a fixed YouTube origin, no autoplay or controls, and discard playlists", () => {
  const song = parseYouTubeSong(
    `https://music.youtube.com/watch?v=${videoId}&t=42&list=album&autoplay=1&controls=1`,
  );
  const url = new URL(youtubeEmbedURL(song));
  assert.equal(url.origin, "https://www.youtube.com");
  assert.equal(url.pathname, `/embed/${videoId}`);
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    controls: "0",
    autoplay: "0",
    playsinline: "1",
    start: "42",
    enablejsapi: "1",
    disablekb: "1",
  });
  assert.equal(
    new URL(youtubeEmbedURL(song, "https://studio.example")).searchParams.get(
      "origin",
    ),
    "https://studio.example",
  );
});
