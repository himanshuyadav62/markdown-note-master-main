import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';

import { useAuth } from './providers/AuthProvider';

export function AuthCallback() {
  const navigate = useNavigate();
  const location = useLocation();
  const { loading } = useAuth();

  useEffect(() => {
    if (loading) return;

    const searchParams = new URLSearchParams(location.search);
    const hashParams = new URLSearchParams(location.hash.replace(/^#/, ''));
    const errorDescription =
      searchParams.get('error_description') ||
      hashParams.get('error_description') ||
      searchParams.get('error') ||
      hashParams.get('error');

    if (errorDescription) {
      toast.error(`Sign-in failed: ${errorDescription}`);
    }

    navigate('/notes', { replace: true });
  }, [loading, location.search, location.hash, navigate]);

  return (
    <div className="h-screen flex items-center justify-center bg-background px-6">
      <div className="rounded-lg border border-border bg-card/60 px-6 py-4 shadow-sm text-sm text-muted-foreground">
        Finishing sign-in...
      </div>
    </div>
  );
}
