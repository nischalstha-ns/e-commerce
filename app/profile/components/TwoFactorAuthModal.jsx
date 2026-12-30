"use client";

// Real TOTP MFA (authenticator app), wired to /api/auth/mfa.
// Replaces the old demo modal that accepted a hardcoded "123456" SMS code
// and wrote a flag nothing enforced. The secret is generated and verified
// server-side; this component only displays the enrollment secret once
// and collects codes. No QR library is bundled, so enrollment is manual
// key entry (or tap the otpauth:// link on the phone with the app).
import { useCallback, useEffect, useState } from "react";
import {
    Modal, ModalContent, ModalHeader, ModalBody, ModalFooter,
    Button, Input, Chip, Spinner,
} from "@heroui/react";
import { Shield, Check, X, AlertTriangle, Smartphone, Key, Copy, RefreshCw } from "lucide-react";
import toast from "react-hot-toast";

async function mfaApi(user, action, payload = {}) {
    const token = await user.getIdToken();
    const res = await fetch("/api/auth/mfa", {
        method: action === "status" ? "GET" : "POST",
        headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
        },
        body: action === "status" ? undefined : JSON.stringify({ action, ...payload }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "MFA request failed");
    return data;
}

export default function TwoFactorAuthModal({ isOpen, onClose, user }) {
    const [status, setStatus] = useState(null); // {enabled, enrolledAt, recoveryCodesRemaining}
    const [step, setStep] = useState("status"); // status|enroll|recovery|disable|regenerate
    const [secret, setSecret] = useState("");
    const [otpauthUri, setOtpauthUri] = useState("");
    const [code, setCode] = useState("");
    const [password, setPassword] = useState("");
    const [usePassword, setUsePassword] = useState(false);
    const [recoveryCodes, setRecoveryCodes] = useState([]);
    const [isLoading, setIsLoading] = useState(false);

    const refreshStatus = useCallback(async () => {
        if (!user) return;
        try {
            setStatus(await mfaApi(user, "status"));
        } catch (error) {
            toast.error(error.message || "Could not load MFA status");
        }
    }, [user]);

    useEffect(() => {
        if (isOpen) {
            setStep("status");
            setCode("");
            setPassword("");
            setUsePassword(false);
            refreshStatus();
        }
    }, [isOpen, refreshStatus]);

    const handleClose = () => {
        // Never keep the enrollment secret / recovery codes in memory.
        setSecret("");
        setOtpauthUri("");
        setRecoveryCodes([]);
        setCode("");
        setPassword("");
        onClose();
    };

    const run = async (fn) => {
        setIsLoading(true);
        try {
            await fn();
        } catch (error) {
            toast.error(error.message || "Something went wrong");
        } finally {
            setIsLoading(false);
        }
    };

    const startEnroll = () => run(async () => {
        const data = await mfaApi(user, "enroll-start");
        setSecret(data.secret);
        setOtpauthUri(data.otpauthUri);
        setCode("");
        setStep("enroll");
    });

    const confirmEnroll = () => run(async () => {
        const data = await mfaApi(user, "enroll-confirm", { code });
        setSecret("");
        setOtpauthUri("");
        setCode("");
        setRecoveryCodes(data.recoveryCodes || []);
        setStep("recovery");
        await refreshStatus();
        toast.success("Two-factor authentication enabled");
    });

    const disable = () => run(async () => {
        await mfaApi(user, "disable",
            usePassword ? { password } : { code });
        setCode("");
        setPassword("");
        setStep("status");
        await refreshStatus();
        toast.success("Two-factor authentication disabled");
    });

    const regenerate = () => run(async () => {
        const data = await mfaApi(user, "regenerate-recovery", { code });
        setCode("");
        setRecoveryCodes(data.recoveryCodes || []);
        setStep("recovery");
        await refreshStatus();
        toast.success("New recovery codes generated — old ones no longer work");
    });

    const copyText = async (text, label) => {
        try {
            await navigator.clipboard.writeText(text);
            toast.success(`${label} copied`);
        } catch {
            toast.error("Copy failed — select and copy manually");
        }
    };

    const enabled = Boolean(status?.enabled);
    const groupedSecret = secret.replace(/(.{4})/g, "$1 ").trim();

    return (
        <Modal isOpen={isOpen} onClose={handleClose} size="md">
            <ModalContent>
                <ModalHeader className="flex flex-col gap-1">
                    <div className="flex items-center gap-2">
                        <div className={`p-2 rounded-full ${enabled ? "bg-green-100" : "bg-blue-100"}`}>
                            <Shield className={`w-5 h-5 ${enabled ? "text-green-600" : "text-blue-600"}`} />
                        </div>
                        <div>
                            <span className="text-lg font-semibold">Two-Factor Authentication</span>
                            <p className="text-sm text-gray-600 font-normal">
                                Authenticator app (TOTP) — required at admin login once enabled
                            </p>
                        </div>
                    </div>
                </ModalHeader>
                <ModalBody>
                    {!status && step === "status" && (
                        <div className="flex justify-center py-6"><Spinner /></div>
                    )}

                    {status && step === "status" && !enabled && (
                        <div className="space-y-4">
                            <div className="text-center">
                                <div className="w-16 h-16 bg-blue-100 rounded-full flex items-center justify-center mx-auto mb-4">
                                    <Smartphone className="w-8 h-8 text-blue-600" />
                                </div>
                                <h3 className="text-lg font-semibold mb-2">Secure your account</h3>
                                <p className="text-gray-600 text-sm">
                                    Use an authenticator app (Google Authenticator, Authy, 1Password…)
                                    to generate a 6-digit code at login. Staff/admin accounts must
                                    enter this code before using admin features.
                                </p>
                            </div>
                            <Button color="primary" className="w-full" isLoading={isLoading}
                                onPress={startEnroll} startContent={<Shield size={16} />}>
                                Set up authenticator
                            </Button>
                        </div>
                    )}

                    {status && step === "status" && enabled && (
                        <div className="space-y-4">
                            <div className="flex items-center gap-3 p-4 bg-green-50 rounded-lg border border-green-200">
                                <div className="p-2 bg-green-100 rounded-full">
                                    <Check className="w-6 h-6 text-green-600" />
                                </div>
                                <div>
                                    <p className="font-medium text-green-900">2FA is active</p>
                                    <p className="text-sm text-green-700">
                                        {status.enrolledAt
                                            ? `Enabled ${new Date(status.enrolledAt).toLocaleDateString()}`
                                            : "Authenticator app connected"}
                                        {" · "}
                                        {status.recoveryCodesRemaining} recovery code
                                        {status.recoveryCodesRemaining === 1 ? "" : "s"} left
                                    </p>
                                </div>
                            </div>
                            {status.recoveryCodesRemaining <= 2 && (
                                <div className="flex gap-2 p-3 bg-yellow-50 rounded-lg border border-yellow-200 text-sm text-yellow-800">
                                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                                    <span>Recovery codes are running low. Generate a new set so you
                                        are not locked out if you lose your phone.</span>
                                </div>
                            )}
                            <Button variant="bordered" className="w-full"
                                onPress={() => { setCode(""); setStep("regenerate"); }}
                                startContent={<RefreshCw size={16} />}>
                                Regenerate recovery codes
                            </Button>
                            <Button color="danger" variant="flat" className="w-full"
                                onPress={() => { setCode(""); setPassword(""); setUsePassword(false); setStep("disable"); }}
                                startContent={<X size={16} />}>
                                Disable 2FA
                            </Button>
                        </div>
                    )}

                    {step === "enroll" && (
                        <div className="space-y-4">
                            <p className="text-sm text-gray-600">
                                In your authenticator app choose <strong>Enter a setup key</strong>,
                                account <strong>{user?.email}</strong>, type <strong>Time based</strong>,
                                and enter this key:
                            </p>
                            <div className="flex items-center gap-2 p-3 bg-gray-50 rounded-lg">
                                <code className="text-sm font-mono break-all flex-1">{groupedSecret}</code>
                                <Button isIconOnly size="sm" variant="light"
                                    onPress={() => copyText(secret, "Setup key")} aria-label="Copy setup key">
                                    <Copy size={16} />
                                </Button>
                            </div>
                            {otpauthUri && (
                                <a href={otpauthUri} className="text-sm text-blue-600 underline">
                                    On this phone? Tap to add to your authenticator app
                                </a>
                            )}
                            <Input
                                label="6-digit code from the app"
                                placeholder="123456"
                                value={code}
                                onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                                startContent={<Key size={16} className="text-gray-400" />}
                                variant="bordered"
                                inputMode="numeric"
                                autoComplete="one-time-code"
                            />
                            <Button color="primary" className="w-full" isLoading={isLoading}
                                isDisabled={code.length !== 6} onPress={confirmEnroll}>
                                Verify &amp; enable
                            </Button>
                        </div>
                    )}

                    {step === "recovery" && (
                        <div className="space-y-4">
                            <div className="flex gap-2 p-3 bg-yellow-50 rounded-lg border border-yellow-200 text-sm text-yellow-800">
                                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                                <span>Save these recovery codes somewhere safe. Each works once
                                    if you lose your phone. They will not be shown again.</span>
                            </div>
                            <div className="grid grid-cols-2 gap-2 p-3 bg-gray-50 rounded-lg">
                                {recoveryCodes.map((c) => (
                                    <code key={c} className="text-sm font-mono">{c}</code>
                                ))}
                            </div>
                            <Button variant="bordered" className="w-full"
                                onPress={() => copyText(recoveryCodes.join("\n"), "Recovery codes")}
                                startContent={<Copy size={16} />}>
                                Copy all codes
                            </Button>
                            <Button color="success" className="w-full"
                                onPress={() => { setRecoveryCodes([]); setStep("status"); }}>
                                I saved them
                            </Button>
                        </div>
                    )}

                    {step === "regenerate" && (
                        <div className="space-y-4">
                            <p className="text-sm text-gray-600">
                                Enter a current authenticator (or recovery) code. This replaces
                                all existing recovery codes.
                            </p>
                            <Input
                                label="Verification code"
                                placeholder="123456"
                                value={code}
                                onChange={(e) => setCode(e.target.value)}
                                variant="bordered"
                                autoComplete="one-time-code"
                            />
                            <Button color="primary" className="w-full" isLoading={isLoading}
                                isDisabled={!code} onPress={regenerate}>
                                Generate new recovery codes
                            </Button>
                            <Button variant="light" className="w-full"
                                onPress={() => setStep("status")}>Back</Button>
                        </div>
                    )}

                    {step === "disable" && (
                        <div className="space-y-4">
                            <div className="flex gap-2 p-3 bg-red-50 rounded-lg border border-red-200 text-sm text-red-800">
                                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                                <span>Disabling removes the authenticator requirement at login.
                                    Confirm with a code or your password.</span>
                            </div>
                            {usePassword ? (
                                <Input
                                    label="Account password"
                                    type="password"
                                    value={password}
                                    onChange={(e) => setPassword(e.target.value)}
                                    variant="bordered"
                                    autoComplete="current-password"
                                />
                            ) : (
                                <Input
                                    label="Authenticator or recovery code"
                                    placeholder="123456"
                                    value={code}
                                    onChange={(e) => setCode(e.target.value)}
                                    variant="bordered"
                                    autoComplete="one-time-code"
                                />
                            )}
                            <Button variant="light" size="sm" className="w-full"
                                onPress={() => setUsePassword(!usePassword)}>
                                {usePassword ? "Use a code instead" : "Use my password instead"}
                            </Button>
                            <Button color="danger" className="w-full" isLoading={isLoading}
                                isDisabled={usePassword ? !password : !code} onPress={disable}>
                                Disable 2FA
                            </Button>
                            <Button variant="light" className="w-full"
                                onPress={() => setStep("status")}>Back</Button>
                        </div>
                    )}
                </ModalBody>
                <ModalFooter>
                    <Chip size="sm" color={enabled ? "success" : "warning"} variant="flat">
                        {enabled ? "Enabled" : "Not enabled"}
                    </Chip>
                    <Button variant="light" onPress={handleClose}>Close</Button>
                </ModalFooter>
            </ModalContent>
        </Modal>
    );
}
