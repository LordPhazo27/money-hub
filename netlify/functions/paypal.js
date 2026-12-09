const PAYPAL_API = "https://api-m.sandbox.paypal.com";

exports.handler = async (event) => {
  const headers = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Content-Type": "application/json",
  };

  if (event.httpMethod === "OPTIONS") {
    return { statusCode: 200, headers, body: "" };
  }

  if (event.httpMethod !== "POST") {
    return {
      statusCode: 405,
      headers,
      body: JSON.stringify({ error: "Method not allowed" }),
    };
  }

  try {
    const clientId = process.env.PAYPAL_CLIENT_ID;
    const clientSecret = process.env.PAYPAL_CLIENT_SECRET;

    if (!clientId || !clientSecret) {
      throw new Error("PayPal credentials are not configured.");
    }

    const body = JSON.parse(event.body || "{}");

    const auth = Buffer.from(
      `${clientId}:${clientSecret}`
    ).toString("base64");

    const tokenResponse = await fetch(
      `${PAYPAL_API}/v1/oauth2/token`,
      {
        method: "POST",
        headers: {
          Authorization: `Basic ${auth}`,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: "grant_type=client_credentials",
      }
    );

    const tokenData = await tokenResponse.json();

    if (!tokenResponse.ok) {
      throw new Error("PayPal authentication failed.");
    }

    const paypalHeaders = {
      Authorization: `Bearer ${tokenData.access_token}`,
      "Content-Type": "application/json",
    };

    if (body.action === "create") {
      const amount = Number(body.amount);

      if (!Number.isFinite(amount) || amount < 1 || amount > 10000) {
        return {
          statusCode: 400,
          headers,
          body: JSON.stringify({ error: "Invalid payment amount." }),
        };
      }

      const orderResponse = await fetch(
        `${PAYPAL_API}/v2/checkout/orders`,
        {
          method: "POST",
          headers: paypalHeaders,
          body: JSON.stringify({
            intent: "CAPTURE",
            purchase_units: [
              {
                amount: {
                  currency_code: "USD",
                  value: amount.toFixed(2),
                },
              },
            ],
          }),
        }
      );

      const order = await orderResponse.json();

      if (!orderResponse.ok) {
        throw new Error("Could not create PayPal order.");
      }

      const approval = order.links?.find(
        (link) => link.rel === "approve"
      );

      return {
        statusCode: 200,
        headers,
        body: JSON.stringify({
          orderID: order.id,
          approvalUrl: approval?.href,
        }),
      };
    }

    if (body.action === "capture") {
      if (!body.orderID) {
        return {
          statusCode: 400,
          headers,
          body: JSON.stringify({ error: "Missing order ID." }),
        };
      }

      const captureResponse = await fetch(
        `${PAYPAL_API}/v2/checkout/orders/${encodeURIComponent(
          body.orderID
        )}/capture`,
        {
          method: "POST",
          headers: paypalHeaders,
        }
      );

      const capture = await captureResponse.json();

      if (!captureResponse.ok) {
        throw new Error("PayPal capture failed.");
      }

      const completed =
        capture.status === "COMPLETED";

      return {
        statusCode: 200,
        headers,
        body: JSON.stringify({
          verified: completed,
          status: capture.status,
          orderID: capture.id,
        }),
      };
    }

    return {
      statusCode: 400,
      headers,
      body: JSON.stringify({ error: "Unknown action." }),
    };
  } catch (error) {
    return {
      statusCode: 500,
      headers,
      body: JSON.stringify({ error: error.message }),
    };
  }
};
