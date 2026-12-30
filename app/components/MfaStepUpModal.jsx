"use client";

// Login step-up prompt: shown by AuthProvider when the session route
// reports an MFA-enrolled staff account that has not verified a TOTP
// code for this login yet. Guarded admin APIs return 403 MFA_REQUIRED
// until POST /api/auth/mfa {action:"verify"} sets the signed cookie, so
// this modal is the UX half of that enforcement. It cannot be dismissed
// except by verifying or signing out.
import { useState } from "react";
import {
    Modal, ModalContent, ModalHeader, ModalBody, ModalFooter, Button, Input,
} from "@heroui/react";
import { Shield, Key } from "lucide-react";
import toast from "react-hot-toast";

export default function MfaStepUpModal({ isOpen, user, onVerified, onSignOut }) {
    const [code, setCode] = useState("");
    const [isLoading, setIsLoading] = useState(false);

    const verify = async () => {
        if (!user || !code) return;
        setIsLoading(true);
        try {
            const token = await user.getIdToken();
            const res = await fetch("/api/auth/mfa", {
                method: "POST",
                headers: {
                    Authorization: `Bearer ${token}`,
                    "Content-Type": "application/json",
                },
                body: JSON.stringify({ action: "verify", code }),
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(data.error || "Verification failed");
            setCode("");
            toast.success("Identity verified");
            onVerified();
        } catch (error) {
            toast.error(error.message || "Invalid verification code");
        } finally {
            setIsLoading(false);
        }
    };

    return (
        <Modal isOpen={isOpen} isDismissable={false} hideCloseButton size="md">
            <ModalContent>
                <ModalHeader className="flex items-center gap-2">
                    <div className="p-2 rounded-full bg-blue-100">
                        <Shield className="w-5 h-5 text-blue-600" />
                    </div>
                    <div>
                        <span className="text-lg font-semibold">Verify it&apos;s you</span>
                        <p className="text-sm text-gray-600 font-normal">
                            This admin account uses two-factor authentication
                        </p>
                    </div>
                </ModalHeader>
                <ModalBody>
                    <Input
                        label="Authenticator or recovery code"
                        placeholder="123456"
                        value={code}
                        onChange={(e) => setCode(e.target.value)}
                        onKeyDown={(e) => { if (e.key === "Enter") verify(); }}
                        startContent={<Key size={16} className="text-gray-400" />}
                        variant="bordered"
                        autoComplete="one-time-code"
                        autoFocus
                        description="6-digit code from your authenticator app, or a recovery code"
                    />
                </ModalBody>
                <ModalFooter>
                    <Button variant="light" onPress={onSignOut}>Sign out</Button>
                    <Button color="primary" isLoading={isLoading}
                        isDisabled={!code} onPress={verify}>
                        Verify
                    </Button>
                </ModalFooter>
            </ModalContent>
        </Modal>
    );
}
