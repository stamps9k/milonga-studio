import type { Page } from "@playwright/test";

declare global {
  interface Window {
    youtubeTest: {
      commands: string[];
      player: {
        iframe: HTMLIFrameElement;
        emit: (state: number) => void;
        setTime: (seconds: number) => void;
        fail: () => void;
        ready: () => void;
        block: boolean;
        duration: number;
        rate: number;
      };
    };
  }
}

/** Fake only YouTube's external API. Real React state, the transport, the
 * media-driven animation clock and iframe lifecycle still run in the browser. */
export async function mockYouTube(page: Page, deferReady = false) {
  await page.route("https://www.youtube.com/embed/**", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<p>Song preview</p>",
    }),
  );
  await page.route("https://www.youtube.com/iframe_api", (route) =>
    route.fulfill({
      contentType: "application/javascript",
      body: `
      window.youtubeTest = { commands: [] };
      window.YT = { Player: class {
        constructor(iframe, options) {
          this.iframe = iframe;
          this.events = options.events;
          this.time = Number(new URL(iframe.src).searchParams.get('start'));
          this.state = 5;
          this.anchor = performance.now();
          this.block = false;
          this.duration = 120;
          this.rate = 1;
          window.youtubeTest.player = this;
          if (!${deferReady}) queueMicrotask(() => this.ready());
        }
        ready() { this.events.onReady(); }
        getCurrentTime() {
          return this.time + (this.state === 1 ? (performance.now() - this.anchor) / 1000 * this.rate : 0);
        }
        getDuration() { return this.duration; }
        setTime(seconds) { this.time = seconds; this.anchor = performance.now(); }
        emit(state) {
          this.setTime(this.getCurrentTime());
          this.state = state;
          this.events.onStateChange({ data: state });
        }
        playVideo() {
          window.youtubeTest.commands.push('play');
          if (this.block) return this.events.onAutoplayBlocked();
          if (this.state !== 1) this.emit(1);
        }
        pauseVideo() {
          window.youtubeTest.commands.push('pause');
          if (this.state !== 2) this.emit(2);
        }
        seekTo(seconds) {
          window.youtubeTest.commands.push('seek:' + seconds);
          this.setTime(seconds);
          if (this.state !== 2) this.playVideo();
        }
        cueVideoById(video) {
          window.youtubeTest.commands.push('cue:' + video.startSeconds);
          this.setTime(video.startSeconds);
          this.emit(5);
        }
        fail() { this.events.onError({ data: 150 }); }
        destroy() { window.youtubeTest.commands.push('destroy'); this.iframe.remove(); }
      }};
      window.onYouTubeIframeAPIReady();
    `,
    }),
  );
}
