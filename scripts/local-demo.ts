/**
 * Prepares a LOCAL Saleor for trying shipping: installs this app for the rial channel "iran" and takes Saleor's
 * own shipping methods out of that channel, so that shoppers there see only this app's methods.
 * Uses the demo administrator of Saleor's sample data. Safe to run again.
 */
import { APP_URL, mutate, saleor, signIn } from "./saleor.ts";

await signIn();

const { channels } = await saleor(`{ channels { id slug currencyCode } }`);
const channel = channels.find(({ slug }: any) => slug === "iran");
if (!channel) throw new Error('There is no channel "iran". Run the payments app\'s npm run local-demo first, or create it.');
if (channel.currencyCode !== "IRR") throw new Error('The channel "iran" must be in IRR.');

/* ---------- Saleor's own methods leave the channel ---------- */

const { shippingZones } = await saleor(
  `query($channel: String!) { shippingZones(first: 100, channel: $channel) { edges { node { name
    shippingMethods { id name channelListings { channel { slug } } } } } } }`,
  { channel: "iran" },
);
for (const { node: zone } of shippingZones.edges) {
  for (const method of zone.shippingMethods) {
    if (!method.channelListings?.some(({ channel: listed }: any) => listed.slug === "iran")) continue;
    await mutate(
      `mutation($id: ID!, $input: ShippingMethodChannelListingInput!) { shippingMethodChannelListingUpdate(id: $id, input: $input) { errors { field message } } }`,
      { id: method.id, input: { removeChannels: [channel.id] } },
    );
    console.log(`Took Saleor's own method "${method.name}" (${zone.name}) out of the channel iran.`);
  }
}

/* ---------- installing the app ---------- */

const { apps } = await saleor(`{ apps(first: 50) { edges { node { id identifier } } } }`);
if (apps.edges.some(({ node }: any) => node.identifier === "saleor.iran-shipping")) console.log("The app is already installed.");
else {
  const { appsInstallations: old } = await saleor(`{ appsInstallations { id status manifestUrl } }`);
  for (const { id } of old.filter((one: any) => one.status === "FAILED" && one.manifestUrl.includes("/api/manifest"))) {
    await mutate(`mutation($id: ID!) { appDeleteFailedInstallation(id: $id) { errors { message } } }`, { id });
  }
  await mutate(
    `mutation($input: AppInstallInput!) { appInstall(input: $input) { appInstallation { id status } errors { field message code } } }`,
    { input: { appName: "ارسال ایرانی", manifestUrl: `${APP_URL}/api/manifest`, permissions: ["MANAGE_SHIPPING"] } },
  );
  for (let tries = 0; tries < 20; tries += 1) {
    const { appsInstallations } = await saleor(`{ appsInstallations { appName status message } }`);
    const mine = appsInstallations.filter(({ appName }: any) => appName === "ارسال ایرانی");
    if (!mine.length) break;
    if (mine.some(({ status }: any) => status === "FAILED")) throw new Error(`Installing failed: ${JSON.stringify(mine)}`);
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  console.log("Installed.");
}
