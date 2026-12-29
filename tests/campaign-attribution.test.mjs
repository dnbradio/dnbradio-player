import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { nextTick } from "vue";
import {
  createRouter,
  createMemoryHistory,
  isNavigationFailure,
} from "vue-router";

async function loadModule(path) {
  const source = await readFile(new URL(path, import.meta.url), "utf8");
  return import(
    `data:text/javascript;base64,${Buffer.from(source).toString("base64")}`
  );
}

const campaign = await loadModule("../plugins/campaign-attribution.js");
const attribution = (await loadModule("../plugins/source-attribution.js"))
  .default;
const stations = await (await loadModule("../data/stations.js")).default();

async function visit(url) {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: "/:pathMatch(.*)*", component: {} }],
  });
  const injected = {};
  attribution(
    { route: router.resolve(url), app: { router } },
    (name, value) => {
      injected[name] = value;
    },
  );
  await router.push(url);
  return { router, streamUrl: injected.stationStreamUrl };
}

async function navigate(router, url) {
  await router.push(url).catch((error) => {
    if (!isNavigationFailure(error)) throw error;
  });
  await nextTick();
}

test("social sources keep the website mount", async () => {
  const { streamUrl } = await visit(
    "/?utm_source=instagram&utm_medium=social&utm_campaign=nye-2026&utm_content=story-1",
  );
  assert.equal(
    streamUrl(stations[0]),
    "https://azura.drmnbss.org/listen/dnbradio/web.mp3",
  );
});

test("campaign tags survive player navigation and keep existing src mounts", async () => {
  const { router, streamUrl } = await visit(
    "/?src=discord&utm_source=discord&utm_medium=social&utm_campaign=live-now&utm_content=homepage",
  );
  await navigate(router, "/stations/2/schedule?calendar=1");
  assert.equal(router.currentRoute.value.query.src, "discord");
  assert.equal(router.currentRoute.value.query.utm_source, "discord");
  assert.equal(router.currentRoute.value.query.utm_campaign, "live-now");
  assert.equal(
    streamUrl(stations[0]),
    "https://azura.drmnbss.org/listen/dnbradio/discord.mp3",
  );
});

test("instagram tags are parsed without inventing a stream mount", () => {
  const tags = campaign.tagsFromQuery({
    utm_source: "Instagram",
    utm_campaign: "NYE 2026",
    utm_content: "story-1",
  });
  assert.equal(tags.source, "instagram");
  assert.equal(tags.medium, "social");
  assert.equal(tags.campaign, "nye-2026");
  assert.equal(tags.content, "story-1");
});
