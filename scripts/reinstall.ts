/** Removes this app from a LOCAL Saleor, so that npm run local-demo installs it again with its current webhooks. */
import { mutate, saleor, signIn } from "./saleor.ts";

await signIn();
const { apps } = await saleor(`{ apps(first: 50) { edges { node { id identifier } } } }`);
const app = apps.edges.map(({ node }: any) => node).find(({ identifier }: any) => identifier === "saleor.iran-shipping");
if (app) {
  await mutate(`mutation($id: ID!) { appDelete(id: $id) { errors { message } } }`, { id: app.id });
  console.log("Removed. The saved methods went with it.");
} else console.log("The app was not installed.");
