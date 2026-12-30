'use client';

import { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { auth, db } from '@/lib/firestore/firebase';
import { onAuthStateChanged, signOut as firebaseSignOut } from 'firebase/auth';
import { doc, getDoc, serverTimestamp } from 'firebase/firestore';
import { useCartStore } from "@/lib/store/cartStore";
import { syncCartToFirestore, clearCartInFirestore } from "@/lib/firestore/cart/write";
import MfaStepUpModal from "@/app/components/MfaStepUpModal";

const AuthContext = createContext({
  user: null,
  userRole: null,
  tenantId: null,
  isLoading: true,
  signOut: async () => {},
});

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [userRole, setUserRole] = useState(null);
  const [tenantId, setTenantId] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  // MFA step-up: true when an MFA-enrolled staff login still needs a TOTP
  // code (session route reports it; guarded APIs enforce it server-side).
  const [mfaStepUpRequired, setMfaStepUpRequired] = useState(false);

  useEffect(() => {
    if (!auth) {
      setIsLoading(false);
      return;
    }

    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      try {
        setUser(firebaseUser);
        // Sync httpOnly session cookie so middleware sees the login
        // (previously nothing set it and protected pages bounced to /login).
        try {
          if (firebaseUser) {
            const token = await firebaseUser.getIdToken();
            const sessionRes = await fetch('/api/auth/session', { method: 'POST', headers: { Authorization: `Bearer ${token}` } });
            const session = await sessionRes.json().catch(() => ({}));
            setMfaStepUpRequired(Boolean(session.mfaRequired && !session.mfaVerified));
          } else {
            setMfaStepUpRequired(false);
            await fetch('/api/auth/session', { method: 'DELETE' });
          }
        } catch {}
        
        if (firebaseUser && db) {
          try {
            const userRef = doc(db, 'users', firebaseUser.uid);
            const userDoc = await getDoc(userRef);
            
            if (userDoc.exists()) {
              const userData = userDoc.data();
              const role = userData?.role || 'customer';
              const validRoles = ['admin', 'shop', 'customer'];
              setUserRole(validRoles.includes(role) ? role : 'customer');
              setTenantId(userData?.tenantId || null);
            } else {
              setUserRole('customer');
              setTenantId(null);
            }

            // Sync local cart items to Firestore on sign-in
            try {
              const { items } = useCartStore.getState();
              if (items.length > 0) {
                await syncCartToFirestore(firebaseUser.uid, items);
              }
            } catch {}
          } catch (error) {
            console.error('Role fetch error:', error);
            setUserRole('customer');
            setTenantId(null);
          }
        } else {
          setUserRole(null);
          setTenantId(null);
        }
      } catch (error) {
        setUserRole('customer');
        setTenantId(null);
      } finally {
        setIsLoading(false);
      }
    });

    return () => unsubscribe();
  }, []);

  const signOut = async () => {
    try {
      await fetch('/api/auth/session', { method: 'DELETE' }).catch(() => {});
      await firebaseSignOut(auth);
    } catch (error) {
      throw error;
    } finally {
      // Clear local state immediately — don't wait for the auth listener.
      setUser(null);
      setUserRole(null);
      setTenantId(null);
      setMfaStepUpRequired(false);
    }
  };

  return (
    <AuthContext.Provider value={{ user, userRole, tenantId, isLoading, signOut, mfaStepUpRequired }}>
      {children}
      <MfaStepUpModal
        isOpen={Boolean(user && mfaStepUpRequired)}
        user={user}
        onVerified={() => setMfaStepUpRequired(false)}
        onSignOut={signOut}
      />
    </AuthContext.Provider>
  );
}

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};

export default AuthProvider;