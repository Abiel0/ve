import * as admin from "firebase-admin";
import Stripe from "stripe";
import express from "express";
import cors from "cors";

// Initialize Firebase Admin for Vercel (External environment)
if (!admin.apps.length) {
  try {
    if (process.env.FIREBASE_SERVICE_ACCOUNT) {
      const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
      admin.initializeApp({
        credential: admin.credential.cert(serviceAccount)
      });
      console.log("Firebase Admin initialized with service account");
    } else {
      // Fallback for local dev if needed, but in production this is required
      admin.initializeApp();
      console.log("Firebase Admin initialized with default credentials");
    }
  } catch (error) {
    console.error("Firebase Admin initialization error:", error);
  }
}

const db = admin.firestore();

// Use the Stripe secret key from environment variables
const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!, {
  apiVersion: "2025-02-24.acacia",
});

const app = express();

// Middlewares
app.use(cors({ origin: true }));

// Checkout Session creation
app.post("/create-checkout-session", express.json(), async (req, res) => {
  const { uid } = req.body;

  if (!uid) {
    return res.status(400).json({ error: "User ID is required" });
  }

  try {
    const session = await stripe.checkout.sessions.create({
      payment_method_types: ["card"],
      line_items: [
        {
          price_data: {
            currency: "gbp",
            product_data: {
              name: "Buy Credits (500 chips)",
              description: "Get 500 chips for more practice sessions.",
            },
            unit_amount: 500, // £5.00
          },
          quantity: 1,
        },
      ],
      mode: "payment",
      success_url: `${req.headers.origin}/dashboard?success=true`,
      cancel_url: `${req.headers.origin}/dashboard?canceled=true`,
      metadata: {
        uid: uid,
      },
    });

    return res.json({ url: session.url });
  } catch (err: any) {
    console.error("Stripe error:", err);
    return res.status(500).json({ error: err.message });
  }
});

// Stripe Webhook
// NOTE: We use express.raw for the webhook to verify the signature
app.post("/webhook", express.raw({ type: "application/json" }), async (req, res) => {
  const sig = req.headers["stripe-signature"];
  const endpointSecret = process.env.STRIPE_WEBHOOK_SECRET;

  let event: Stripe.Event;

  try {
    if (endpointSecret && sig) {
      event = stripe.webhooks.constructEvent(req.body, sig, endpointSecret);
    } else {
      // In development/sandbox without signature verification if secret is missing
      console.warn("No webhook secret found, skipping signature verification (Insecure!)");
      event = JSON.parse(req.body.toString());
    }
  } catch (err: any) {
    console.error(`Webhook Error: ${err.message}`);
    return res.status(400).send(`Webhook Error: ${err.message}`);
  }

  if (event.type === "checkout.session.completed") {
    const session = event.data.object as Stripe.Checkout.Session;
    const uid = session.metadata?.uid;

    if (uid) {
      console.log(`Payment successful for user ${uid}. Adding 500 chips.`);
      
      try {
        await db.collection("users").doc(uid).set(
          { 
            chips: admin.firestore.FieldValue.increment(500) 
          }, 
          { merge: true }
        );
      } catch (dbErr) {
        console.error("Database error while adding chips:", dbErr);
        return res.status(500).json({ error: "Failed to update credits" });
      }
    }
  }

  return res.json({ received: true });
});

// Fallback for 404s to ensure JSON is always returned
app.use((req, res) => {
  res.status(404).json({ error: `Route ${req.method} ${req.url} not found` });
});

export default app;
