import React, { useEffect, useState } from 'react';
import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { Download, X } from 'lucide-react';

const APK_URL =
  'https://github.com/Shivunxg/Shivunxg-Rider-App/releases/latest/download/app-debug.apk';

const RELEASES_API =
  'https://api.github.com/repos/Shivunxg/Shivunxg-Rider-App/releases/latest';

export const UpdateBanner: React.FC = () => {
  const [show, setShow] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    if (!Capacitor.isNativePlatform() || dismissed) return;

    let cancelled = false;

    async function check() {
      try {
        const [info, res] = await Promise.all([
          App.getInfo(),
          fetch(RELEASES_API, { headers: { Accept: 'application/vnd.github+json' } }),
        ]);

        if (cancelled || !res.ok) return;

        const release = await res.json() as { tag_name?: string };
        // tag_name format: "v23" → 23; "latest" → skip
        const tagNum = parseInt((release.tag_name ?? '').replace(/^v/, ''), 10);
        const currentBuild = parseInt(String(info.build), 10);

        if (!isNaN(tagNum) && !isNaN(currentBuild) && tagNum > currentBuild) {
          setShow(true);
        }
      } catch {
        // silent — no update banner if check fails
      }
    }

    void check();
    return () => { cancelled = true; };
  }, [dismissed]);

  if (!show || dismissed) return null;

  return (
    <div
      style={{
        position: 'fixed',
        bottom: 0,
        left: 0,
        right: 0,
        zIndex: 9999,
        background: '#1A3D2B',
        borderTop: '2px solid #F5A623',
        padding: '12px 16px',
        display: 'flex',
        alignItems: 'center',
        gap: 12,
        boxShadow: '0 -4px 24px rgba(0,0,0,0.25)',
      }}
    >
      <Download size={18} style={{ color: '#F5A623', flexShrink: 0 }} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <p style={{ margin: 0, fontSize: 13, fontWeight: 700, color: '#fff' }}>
          New version available
        </p>
        <p style={{ margin: 0, fontSize: 11, color: 'rgba(255,255,255,0.6)', marginTop: 2 }}>
          Download and install to get the latest updates
        </p>
      </div>
      <a
        href={APK_URL}
        style={{
          flexShrink: 0,
          padding: '8px 14px',
          background: '#F5A623',
          color: '#1A3D2B',
          borderRadius: 10,
          fontSize: 12,
          fontWeight: 700,
          textDecoration: 'none',
          whiteSpace: 'nowrap',
        }}
      >
        Update
      </a>
      <button
        onClick={() => setDismissed(true)}
        style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 4, flexShrink: 0 }}
      >
        <X size={16} style={{ color: 'rgba(255,255,255,0.5)' }} />
      </button>
    </div>
  );
};
