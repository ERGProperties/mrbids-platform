import { NextResponse } from "next/server";
import Stripe from "stripe";
import { stripe } from "@/lib/stripe";
import { prisma } from "@/lib/prisma";

export async function POST(req: Request) {
  const body = await req.text();
  const signature = req.headers.get("stripe-signature");

  if (!signature) {
    return new NextResponse("Missing Stripe signature", {
      status: 400,
    });
  }

  let event: Stripe.Event;

  try {
    event = stripe.webhooks.constructEvent(
      body,
      signature,
      process.env.STRIPE_WEBHOOK_SECRET!
    );
  } catch (error) {
    console.error("[STRIPE_WEBHOOK_SIGNATURE_ERROR]", error);

    return new NextResponse("Webhook Error", {
      status: 400,
    });
  }

  try {
    // --------------------------------------------------
    // BUYER PAYMENT METHOD SAVED
    // --------------------------------------------------
    if (event.type === "setup_intent.succeeded") {
      const setupIntent = event.data.object as Stripe.SetupIntent;

      const userId = setupIntent.metadata?.userId;
      const customerId =
        typeof setupIntent.customer === "string"
          ? setupIntent.customer
          : setupIntent.customer?.id;

      const paymentMethodId =
        typeof setupIntent.payment_method === "string"
          ? setupIntent.payment_method
          : setupIntent.payment_method?.id;

      if (!userId || !customerId || !paymentMethodId) {
        console.error(
          "[STRIPE_SETUP_INTENT_ERROR] Missing user, customer, or payment method",
          setupIntent.id
        );

        return NextResponse.json({
          received: true,
          warning: "Missing SetupIntent information",
        });
      }

      const user = await prisma.user.findUnique({
        where: { id: userId },
      });

      if (!user) {
        console.error(
          "[STRIPE_SETUP_INTENT_ERROR] User not found:",
          userId
        );

        return NextResponse.json({
          received: true,
          warning: "User not found",
        });
      }

      // The SetupIntent must belong to the Stripe customer
      // already associated with this MrBids account.
      if (user.stripeCustomerId !== customerId) {
        console.error(
          "[STRIPE_SETUP_INTENT_ERROR] Customer mismatch",
          userId
        );

        return NextResponse.json({
          received: true,
          warning: "Customer mismatch",
        });
      }

      // Independently verify that the payment method is
      // attached to this customer and is a card.
      const paymentMethod =
        await stripe.paymentMethods.retrieve(paymentMethodId);

      const attachedCustomer =
        typeof paymentMethod.customer === "string"
          ? paymentMethod.customer
          : paymentMethod.customer?.id;

      if (
        attachedCustomer !== customerId ||
        paymentMethod.type !== "card"
      ) {
        console.error(
          "[STRIPE_SETUP_INTENT_ERROR] Invalid payment method",
          paymentMethodId
        );

        return NextResponse.json({
          received: true,
          warning: "Invalid payment method",
        });
      }

      await prisma.user.update({
        where: { id: userId },
        data: {
          stripePaymentMethodId: paymentMethodId,
          paymentMethodVerifiedAt: new Date(),
        },
      });

      console.log(
        "[STRIPE_SETUP_INTENT_SUCCESS] Payment method saved for user:",
        userId
      );
    }

    // --------------------------------------------------
    // MARKETPLACE AUCTION CHECKOUT COMPLETED
    // --------------------------------------------------
    if (event.type === "checkout.session.completed") {
      const session = event.data.object as Stripe.Checkout.Session;

      const auctionId = session.metadata?.auctionId;

      // Only mark the auction paid after Stripe confirms payment.
      if (auctionId && session.payment_status === "paid") {
        await prisma.marketplaceAuction.update({
          where: {
            id: auctionId,
          },
          data: {
            paymentStatus: "PAID",
            stripeSessionId: session.id,
            paidAt: new Date(),
          },
        });

        console.log(
          "[STRIPE_CHECKOUT_SUCCESS] Marketplace auction paid:",
          auctionId
        );
      }
    }

    return NextResponse.json({
      received: true,
    });
  } catch (error) {
    console.error("[STRIPE_WEBHOOK_PROCESSING_ERROR]", error);

    // A server error tells Stripe to retry delivery.
    return new NextResponse("Webhook processing failed", {
      status: 500,
    });
  }
}