"use client";

import { useEffect, useState } from "react";
import { loadStripe } from "@stripe/stripe-js";
import {
  Elements,
  PaymentElement,
  useElements,
  useStripe,
} from "@stripe/react-stripe-js";

const stripePromise = loadStripe(
  process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY!
);

function PaymentForm() {
  const stripe = useStripe();
  const elements = useElements();

  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [complete, setComplete] = useState(false);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();

    if (!stripe || !elements) return;

    setLoading(true);
    setMessage("");

    const { error, setupIntent } = await stripe.confirmSetup({
      elements,
      confirmParams: {
        return_url: `${window.location.origin}/account/payment-method`,
      },
      redirect: "if_required",
    });

    if (error) {
      setMessage(error.message || "Unable to save your payment method.");
      setLoading(false);
      return;
    }

    if (setupIntent?.status === "succeeded") {
      setComplete(true);
      setMessage(
        "Your payment method was successfully saved. We're finalizing verification."
      );
    } else {
      setMessage("Your payment method is being processed.");
    }

    setLoading(false);
  }

  if (complete) {
    return (
      <div className="rounded-xl border border-green-200 bg-green-50 p-6">
        <h2 className="text-xl font-semibold text-green-800">
          Payment Method Saved
        </h2>
        <p className="mt-2 text-green-700">{message}</p>
        <p className="mt-3 text-sm text-green-700">
          Your account will be ready to bid once verification is recorded.
        </p>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      <PaymentElement />

      {message && (
        <p className="text-sm text-red-600" role="alert">
          {message}
        </p>
      )}

      <button
        type="submit"
        disabled={!stripe || !elements || loading}
        className="w-full rounded-lg bg-black px-6 py-3 font-semibold text-white transition hover:bg-gray-800 disabled:cursor-not-allowed disabled:opacity-50"
      >
        {loading ? "Saving Payment Method..." : "Save Payment Method"}
      </button>

      <p className="text-xs text-gray-500">
        Your card details are securely handled by Stripe. MrBids does not
        store your full card number.
      </p>
    </form>
  );
}

export default function PaymentMethodPage() {
  const [clientSecret, setClientSecret] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [redirectSuccess, setRedirectSuccess] = useState(false);

  useEffect(() => {
    let cancelled = false;

    async function initialize() {
      try {
        // Check whether Stripe has returned the buyer from authentication.
        const params = new URLSearchParams(window.location.search);
        const returnedSecret = params.get("setup_intent_client_secret");

        if (returnedSecret) {
          const stripe = await stripePromise;

          if (!stripe) {
            throw new Error("Stripe could not be initialized.");
          }

          const result = await stripe.retrieveSetupIntent(returnedSecret);

          if (result.setupIntent?.status === "succeeded") {
            if (!cancelled) setRedirectSuccess(true);
            return;
          }

          if (result.error) {
            throw new Error(result.error.message);
          }
        }

        const response = await fetch("/api/stripe/setup-intent", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
        });

        const data = await response.json();

        if (!response.ok) {
          throw new Error(data.error || "Unable to initialize payment setup.");
        }

        if (!data.clientSecret) {
          throw new Error("Stripe did not return a SetupIntent client secret.");
        }

        if (!cancelled) setClientSecret(data.clientSecret);
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error
              ? err.message
              : "Something went wrong. Please try again."
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    initialize();

    return () => {
      cancelled = true;
    };
  }, []);

  if (loading) {
    return (
      <main className="mx-auto max-w-xl px-6 py-16">
        <p className="text-gray-600">Preparing secure payment setup...</p>
      </main>
    );
  }

  if (redirectSuccess) {
    return (
      <main className="mx-auto max-w-xl px-6 py-16">
        <div className="rounded-xl border border-green-200 bg-green-50 p-6">
          <h1 className="text-2xl font-bold text-green-800">
            Payment Method Saved
          </h1>
          <p className="mt-3 text-green-700">
            Stripe successfully confirmed your payment method. Your account
            verification is being finalized.
          </p>
        </div>
      </main>
    );
  }

  if (error) {
    return (
      <main className="mx-auto max-w-xl px-6 py-16">
        <h1 className="text-2xl font-bold">Payment Method Setup</h1>
        <p className="mt-4 text-red-600">{error}</p>
        <button
          onClick={() => window.location.reload()}
          className="mt-5 rounded-lg bg-black px-5 py-3 text-white"
        >
          Try Again
        </button>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-xl px-6 py-16">
      <h1 className="text-3xl font-bold text-gray-900">
        Add Your Payment Method
      </h1>

      <p className="mt-3 mb-8 text-gray-600">
        Before placing bids on MrBids, add a valid payment method. If you win
        an auction, this card may be used to collect your winning payment.
      </p>

      {clientSecret && (
        <Elements
          stripe={stripePromise}
          options={{
            clientSecret,
            appearance: {
              theme: "stripe",
            },
          }}
        >
          <PaymentForm />
        </Elements>
      )}
    </main>
  );
}