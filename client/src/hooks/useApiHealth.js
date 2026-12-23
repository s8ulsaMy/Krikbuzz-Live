import { useCallback, useEffect, useState } from 'react';
import { fetchHealth } from '../services/healthService.js';

export function useApiHealth() {
  const [status, setStatus] = useState('checking');
  const [error, setError] = useState(null);

  const checkHealth = useCallback(async () => {
    setStatus('checking');
    setError(null);
    try {
      const data = await fetchHealth();
      if (data?.status === 'ok') {
        setStatus('connected');
      } else {
        setStatus('disconnected');
        setError('Unexpected health response from API');
      }
    } catch (err) {
      setStatus('disconnected');
      setError(err.message || 'Unable to reach API');
    }
  }, []);

  useEffect(() => {
    checkHealth();
  }, [checkHealth]);

  return {
    status,
    error,
    retry: checkHealth,
  };
}
