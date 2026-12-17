/** Talking to a LOCAL Saleor as its demo administrator. Used by the scripts only. */
export const API = process.env.SALEOR_API_URL ?? "";
export const APP_URL = process.env.APP_URL ?? "";
if (new URL(API).hostname !== "localhost") throw new Error("These scripts only work with a Saleor on localhost.");

let token = "";

export async function saleor(query: string, variables: object = {}, asShopper = false): Promise<any> {
  const response = await fetch(API, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(token && !asShopper && { Authorization: `Bearer ${token}` }) },
    body: JSON.stringify({ query, variables }),
  });
  const { data, errors } = (await response.json()) as any;
  if (errors) throw new Error(errors[0].message);
  return data;
}

/** Like saleor(), but also fails on the mutation's own errors. */
export async function mutate(query: string, variables: object = {}, asShopper = false): Promise<any> {
  const data = await saleor(query, variables, asShopper);
  for (const [name, answer] of Object.entries<any>(data)) {
    if (answer?.errors?.length) throw new Error(`${name}: ${JSON.stringify(answer.errors)}`);
  }
  return data;
}

export async function signIn() {
  const email = process.env.DEMO_EMAIL ?? "admin@example.com";
  const password = process.env.DEMO_PASSWORD ?? "admin";
  const { tokenCreate } = await mutate(
    `mutation($email: String!, $password: String!) { tokenCreate(email: $email, password: $password) { token errors { message } } }`,
    { email, password },
  );
  token = tokenCreate.token;
}

/** A token for the app's own pages, as the dashboard gives them to the signed-in staff member. */
export async function appPageToken(identifier: string) {
  const { apps } = await saleor(`{ apps(first: 50) { edges { node { id identifier } } } }`);
  const installed = apps.edges.map(({ node }: any) => node).find((app: any) => app.identifier === identifier);
  if (!installed) throw new Error("The app is not installed. Run npm run local-demo first.");
  return (await saleor(`query($id: ID!) { app(id: $id) { accessToken } }`, { id: installed.id })).app.accessToken as string;
}
