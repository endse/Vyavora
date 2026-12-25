import { useEffect, useState } from "react";
import { Button } from "@/components/ui";
import { useVyavora } from "@/components/vyavora-provider";
import { apiRequest } from "@/lib/api-client";

interface BusinessDetails {
  displayName: string;
  legalName: string;
  address: string | null;
  phone: string | null;
  gstin: string | null;
  billTrialCopy: boolean;
}

const GSTIN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const inputClass =
  "os-well h-10.5 w-full rounded-xl px-3.5 text-[13.5px] text-ink outline-none focus:border-lime disabled:opacity-60";

/** The shop's own details. All of them are printed on its bills. */
export function BusinessDetailsForm() {
  const { session, activeBusinessId, refreshLiveData, pushToast } = useVyavora();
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
      className="grid gap-4 p-5 sm:grid-cols-2 sm:p-6"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <label>
        <span className="mb-2 block text-[12px] font-medium text-muted">Shop name</span>
        <input value={details.displayName} maxLength={200} onChange={(e) => change({ displayName: e.target.value })} className={inputClass} />
      </label>
      <label>
        <span className="mb-2 block text-[12px] font-medium text-muted">Legal name (as registered for GST)</span>
        <input value={details.legalName} maxLength={200} onChange={(e) => change({ legalName: e.target.value })} className={inputClass} />
      </label>
      <label className="sm:col-span-2">
        <span className="mb-2 block text-[12px] font-medium text-muted">Address</span>
        <textarea
          value={details.address ?? ""}
          rows={2}
          maxLength={500}
          onChange={(e) => change({ address: e.target.value })}
          className="os-well w-full resize-none rounded-xl p-3.5 text-[13.5px] text-ink outline-none focus:border-lime"
        />
      </label>
      <label>
        <span className="mb-2 block text-[12px] font-medium text-muted">Phone</span>
        <input type="tel" value={details.phone ?? ""} maxLength={40} onChange={(e) => change({ phone: e.target.value })} className={inputClass} />
      </label>
      <label>
        <span className="mb-2 block text-[12px] font-medium text-muted">GSTIN</span>
        <input
          value={details.gstin ?? ""}
          maxLength={15}
          spellCheck={false}
          onChange={(e) => change({ gstin: e.target.value.toUpperCase() })}
          className={`${inputClass} font-mono`}
        />
      </label>
      <label className="flex items-start gap-3 sm:col-span-2">
        <input
          type="checkbox"
          checked={details.billTrialCopy}
          onChange={(e) => change({ billTrialCopy: e.target.checked })}
          className="mt-0.5 h-4.5 w-4.5 accent-lime"
        />
        <span>
          <span className="block text-[13px] font-medium text-ink">Print “Trial copy” on bills</span>
          <span className="mt-0.5 block text-[12px] text-muted">
            Keep this on while the shop still gives customers bills from its current system.
          </span>
        </span>
      </label>
      {error && (
        <p role="alert" className="text-[12.5px] text-danger sm:col-span-2">
          {error}
        </p>
      )}
      <div className="sm:col-span-2">
        <Button type="submit" variant="primary" size="sm" disabled={saving}>
          {saving ? "Saving…" : "Save shop details"}
        </Button>
      </div>
    </form>
  );
}
