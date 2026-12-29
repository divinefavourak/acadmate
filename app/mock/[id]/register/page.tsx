"use client";

import { useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { genConfig } from "react-nice-avatar";
import type { AvatarFullConfig } from "react-nice-avatar";
import { apiClient, ApiError } from "@/lib/api/client";
import { AUTH_LINK, AuthCard, AuthHeading, Field, FormError } from "@/app/components/AuthCard";
import { ExamScreen } from "@/app/components/ExamScreen";
import UserAvatar from "@/app/components/UserAvatar";

const MAX_AVATAR_BYTES = 2 * 1024 * 1024; // 2 MB

export default function MockRegisterPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();

  const [phone, setPhone] = useState("");
  const [name, setName] = useState("");
  const [pin, setPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  // Avatar: a random generated config by default; the user may re-randomise or
  // upload a photo. Uploaded image wins when present.
  const [avatarConfig, setAvatarConfig] = useState<AvatarFullConfig>(() => genConfig());
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  function randomizeAvatar() {
    setAvatarConfig(genConfig());
    setAvatarUrl(null);
  }

  function handleAvatarFile(e: React.ChangeEvent<HTMLInputElement>) {
    const input = e.target;
    const file = input.files?.[0];
    // Always clear the input so re-selecting the same file fires onChange again.
    input.value = "";
    if (!file) return;
    if (file.size > MAX_AVATAR_BYTES) { setError("Image too large — please pick one under 2 MB."); return; }
    setError("");
    const reader = new FileReader();
    reader.onload = () => {
      // Downscale + square-crop to a small thumbnail so we never store/serve a
      // multi-MB data URL (keeps leaderboard polling light).
      const img = new window.Image();
      img.onload = () => {
        const size = 128;
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext("2d");
        if (!ctx) { setAvatarUrl(reader.result as string); return; }
        const min = Math.min(img.width, img.height);
        ctx.drawImage(img, (img.width - min) / 2, (img.height - min) / 2, min, min, 0, 0, size, size);
        setAvatarUrl(canvas.toDataURL("image/jpeg", 0.82));
      };
      img.onerror = () => setError("Could not read that image. Please try another.");
      img.src = reader.result as string;
    };
    reader.readAsDataURL(file);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (pin !== confirmPin) { setError("PINs do not match"); return; }
    if (!/^\d{4}$/.test(pin)) { setError("PIN must be exactly 4 digits"); return; }
    setSubmitting(true);
    try {
      await apiClient(`/api/mock/${id}/register`, {
        method: "POST",
        skipAuth: true,
        body: JSON.stringify({
          phone: phone.trim(),
          name: name.trim(),
          pin,
          ...(avatarUrl ? { avatarUrl } : { avatarConfig }),
        }),
      });
      router.push(`/mock/${id}/login?registered=1`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Registration failed. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <ExamScreen art>
      <AuthCard bar="Mock exam registration">
        <AuthHeading title="Register">Your phone number must be on the approved list.</AuthHeading>

        <form onSubmit={handleSubmit} className="space-y-5">
          <div className="flex items-center gap-4">
            <UserAvatar
              avatarConfig={avatarUrl ? null : (avatarConfig as unknown as Record<string, unknown>)}
              avatarUrl={avatarUrl}
              name={name}
              size={80}
              className="shrink-0 ring-4 ring-brand-200"
            />
            <div>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={randomizeAvatar} className="rounded-xl border-2 border-slate-300 bg-white px-3.5 py-2 text-sm font-semibold hover:border-brand-600 hover:bg-brand-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600">
                  New avatar
                </button>
                <button type="button" onClick={() => fileRef.current?.click()} className="rounded-xl border-2 border-slate-300 bg-white px-3.5 py-2 text-sm font-semibold hover:border-brand-600 hover:bg-brand-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600">
                  Upload photo
                </button>
              </div>
              <p className="mt-2 text-sm text-slate-600">Photos up to 2 MB.</p>
              <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={handleAvatarFile} />
            </div>
          </div>

          <Field
            label="Phone number"
            required
            type="tel"
            autoComplete="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="08012345678"
          />
          <Field
            label="Full name"
            required
            type="text"
            autoComplete="name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Your full name"
          />
          <Field
            label="4-digit PIN"
            required
            type="password"
            inputMode="numeric"
            maxLength={4}
            pattern="\d{4}"
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
            placeholder="••••"
          />
          <Field
            label="PIN again"
            required
            type="password"
            inputMode="numeric"
            maxLength={4}
            pattern="\d{4}"
            value={confirmPin}
            onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, ""))}
            placeholder="••••"
          />
          {error && <FormError>{error}</FormError>}
          <button type="submit" disabled={submitting} className="keycap keycap-blue w-full">
            {submitting ? "Registering…" : "Register"}
          </button>
        </form>

        <p className="mt-6 text-center text-slate-600">
          Already registered?{" "}
          <Link href={`/mock/${id}/login`} className={AUTH_LINK}>
            Log in
          </Link>
        </p>
        <p className="mt-3 text-center text-sm">
          <Link href={`/mock/${id}`} className="font-semibold text-slate-600 underline underline-offset-4 hover:text-slate-900">
            Back to exam info
          </Link>
        </p>
      </AuthCard>
    </ExamScreen>
  );
}
