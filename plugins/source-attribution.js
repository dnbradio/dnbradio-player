const mounts = Object.freeze({
  web: "web.mp3",
  discord: "discord.mp3",
  tunein: "tunein.mp3",
  radionet: "radionet.mp3",
});
const campaignKeys = [
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_content",
  "utm_term",
];

function campaignQuery(query = {}) {
  const kept = {};
  for (const key of campaignKeys) {
    if (typeof query[key] === "string" && query[key] !== "") {
      kept[key] = query[key];
    }
  }
  return kept;
}

export default function ({ route, app }, inject) {
  const source =
    typeof route.query.src === "string" &&
    Object.prototype.hasOwnProperty.call(mounts, route.query.src)
      ? route.query.src
      : "web";
  const campaign = campaignQuery(route.query);

  inject("stationStreamUrl", (station) =>
    station?.id === 1
      ? `https://azura.drmnbss.org/listen/dnbradio/${mounts[source]}`
      : station?.streams?.[0]?.url
  );

  if (source !== "web" || Object.keys(campaign).length > 0) {
    app.router.beforeEach((to, from, next) => {
      const nextCampaign = campaignQuery(to.query);
      const campaignMatches = Object.keys(campaign).every(
        (key) => nextCampaign[key] === campaign[key],
      );
      const sourceMatches = source === "web" || to.query.src === source;
      if (sourceMatches && campaignMatches) {
        next();
      } else {
        next({
          path: to.path,
          query: {
            ...to.query,
            ...campaign,
            ...(source === "web" ? {} : { src: source }),
          },
          hash: to.hash,
        });
      }
    });
  }
}
