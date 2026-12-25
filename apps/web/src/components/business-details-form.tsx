import { useEffect, useState } from "react";
import { Btn, Field, Notice } from "@/shop/ui";
import { useVyavora } from "@/components/vyavora-provider";
import { apiRequest, loadWebSession } from "@/lib/api-client";

interface BusinessDetails {
  displayName: string;
  legalName: string;
  address: string | null;
  phone: string | null;
  gstin: string | null;
  billTrialCopy: boolean;
}

const GSTIN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

/** The shop's own details. All of them are printed on its bills. */
export function BusinessDetailsForm() {
  const { session, setSession, activeBusinessId, refreshLiveData, pushToast } = useVyavora();
  const [details, setDetails] = useState<BusinessDetails | null>(null);
  const [savedGstin, setSavedGstin] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const businessId = activeBusinessId || session?.businessId || "";
  const token = session?.accessToken;

  useEffect(() => {
    if (!token || !businessId) return;
    let current = true;
    setDetails(null);
    apiRequest<{ business: BusinessDetails }>(`/api/v1/businesses/${businessId}`, { token, businessId })
      .then(({ data: { business } }) => {
        if (!current) return;
        setDetails(business);
        setSavedGstin(business.gstin);
        setError("");
      })
      .catch((e) => {
        if (current) setError(`Could not load the shop details. ${e instanceof Error ? e.message : String(e)}`);
      });
    return () => {
      current = false;
    };
    // Not on every new token: a renewed sign-in must not clear what is being typed.
  }, [Boolean(token), session?.userEmail, businessId]);

  if (!session) return <p className="p-5 text-[13px] text-muted sm:p-6">Sign in to see the shop details.</p>;
  if (!details) {
    return (
      <p role={error ? "alert" : "status"} className="p-5 text-[13px] text-muted sm:p-6">
        {error || "Loading…"}
      </p>
    );
  }

  const change = (patch: Partial<BusinessDetails>) => setDetails({ ...details, ...patch });

  const save = async () => {
    const gstin = details.gstin?.trim() ?? "";
    if (!details.displayName.trim() || !details.legalName.trim()) {
      setError("Enter the shop name and the legal name.");
      return;
    }
    if (gstin && !GSTIN.test(gstin)) {
      setError("The GSTIN should have 15 characters, like 27ABCDE1234F1Z5.");
      return;
    }
    if (!gstin && savedGstin) {
      setError("The GSTIN can be changed but not removed.");
      return;
    }
    setError("");
    setSaving(true);
    try {
      const { data } = await apiRequest<{ business: BusinessDetails }>(`/api/v1/businesses/${businessId}`, {
        method: "PATCH",
        token: session.accessToken,
        businessId,
        body: {
          displayName: details.displayName.trim(),
          legalName: details.legalName.trim(),
          address: details.address?.trim() || null,
          phone: details.phone?.trim() || null,
          ...(gstin ? { gstin } : {}),
          billTrialCopy: details.billTrialCopy,
        },
      });
      setDetails(data.business);
      setSavedGstin(data.business.gstin);
      // Read again: the sign-in may have been renewed while this was saving.
      const signedIn = loadWebSession();
      if (signedIn?.businessId === businessId) setSession({ ...signedIn, businessName: data.business.displayName });
      pushToast("Shop details saved", data.business.displayName, "success");
      await refreshLiveData();
    } catch (e) {
      setError(`The details were not saved. ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      noValidate
      className="grid gap-4 p-5 sm:grid-cols-2 sm:p-6"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <Field label="Shop name" value={details.displayName} maxLength={200} onChange={(e) => change({ displayName: e.target.value })} />
      <Field label="Legal name (as registered for GST)" value={details.legalName} maxLength={200} onChange={(e) => change({ legalName: e.target.value })} />
      <label className="sm:col-span-2">
        <span className="mb-1.5 block text-[15px] font-medium">Address</span>
        <textarea
          value={details.address ?? ""}
          rows={2}
          maxLength={500}
          onChange={(e) => change({ address: e.target.value })}
          className="w-full resize-none rounded-xl border border-line bg-surface p-3.5 text-[16px] text-ink outline-none focus:border-lime"
        />
      </label>
      <Field label="Phone" type="tel" value={details.phone ?? ""} maxLength={40} onChange={(e) => change({ phone: e.target.value })} />
      <Field label="GSTIN" value={details.gstin ?? ""} maxLength={15} spellCheck={false} onChange={(e) => change({ gstin: e.target.value.toUpperCase() })} />
      <label className="flex items-start gap-3 sm:col-span-2">
        <input
          type="checkbox"
          checked={details.billTrialCopy}
          onChange={(e) => change({ billTrialCopy: e.target.checked })}
          className="mt-0.5 h-5 w-5 accent-lime"
        />
        <span>
          <span className="block text-[15px] font-medium">Print “Trial copy” on bills</span>
          <span className="block text-[14px] text-muted">Keep this on while the shop still gives customers bills from its current system.</span>
        </span>
      </label>
      {error && <Notice look="problem" className="sm:col-span-2">{error}</Notice>}
      <div className="sm:col-span-2">
        <Btn type="submit" look="primary" disabled={saving}>
          {saving ? "Saving…" : "Save shop details"}
        </Btn>
      </div>
    </form>
  );
}
