import { redirect, Form, useActionData, useLoaderData } from "react-router";
import { login } from "../../shopify.server";
import { loginErrorMessage } from "./error.server";
import styles from "./styles.module.css";

export const loader = async ({ request }) => {
  const url = new URL(request.url);

  if (url.searchParams.get("shop")) {
    throw redirect(`/app?${url.searchParams.toString()}`);
  }

  return { showForm: Boolean(login) };
};

export const action = async ({ request }) => {
  const errors = loginErrorMessage(await login(request));

  return { errors };
};

export default function App() {
  const { showForm } = useLoaderData();
  const actionData = useActionData();
  const errors = actionData?.errors;

  return (
    <div className={styles.index}>
      <div className={styles.content}>
        <h1 className={styles.heading}>CODTrack — COD Form for Shopify</h1>
        <p className={styles.text}>
          Add a fast cash-on-delivery order form to your product pages with
          Algerian wilaya/commune shipping rates and Ecotrack carrier sync.
        </p>
        {showForm && (
          <Form className={styles.form} method="post">
            <label className={styles.label}>
              <span>Shop domain</span>
              <input className={styles.input} type="text" name="shop" />
              <span>{errors?.shop ?? "e.g: my-shop-domain.myshopify.com"}</span>
            </label>
            <button className={styles.button} type="submit">
              Log in
            </button>
          </Form>
        )}
        <ul className={styles.list}>
          <li>
            <strong>Customizable COD form</strong>. Arabic RTL, French, and
            English support with product variant rows and custom fields.
          </li>
          <li>
            <strong>Wilaya &amp; stop-desk pricing</strong>. Automatic shipping
            rates and commune validation per wilaya.
          </li>
          <li>
            <strong>Ecotrack carrier integration</strong>. Upload confirmed
            orders, print labels, and sync delivery statuses to Shopify.
          </li>
        </ul>
        <p style={{ marginTop: 24, fontSize: 13 }}>
          <a href="/privacy">Privacy Policy</a> &middot;{" "}
          <a href="/support">Support</a>
        </p>
      </div>
    </div>
  );
}
