import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';

interface ModalPortalProps {
  children: React.ReactNode;
  onClose?: () => void;
  closeOnBackdrop?: boolean;
  backdropClassName?: string;
  innerClassName?: string;
  zIndexClass?: string;
  role?: string;
  ariaModal?: boolean;
  ariaLabel?: string;
  ariaLabelledBy?: string;
}

/**
 * Portals dialogs directly to document.body with an outer scroll-safe viewport
 * container using dynamic viewport height (`100dvh`) and safe top spacing so
 * popups never get trapped under the fixed header or clipped above the top edge
 * on mobile Chrome / small screens.
 */
export const ModalPortal: React.FC<ModalPortalProps> = ({
  children,
  onClose,
  closeOnBackdrop = true,
  backdropClassName = 'animate-backdrop-fade bg-[#0C252E]/60 backdrop-blur-sm',
  innerClassName = '',
  zIndexClass = 'z-[100]',
  role = 'dialog',
  ariaModal = true,
  ariaLabel,
  ariaLabelledBy,
}) => {
  useEffect(() => {
    if (!onClose || !closeOnBackdrop) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose, closeOnBackdrop]);

  if (typeof document === 'undefined') return null;

  const handleBackdropMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.target === e.currentTarget && closeOnBackdrop && onClose) {
      onClose();
    }
  };

  return createPortal(
    <div
      onMouseDown={handleBackdropMouseDown}
      role={role}
      aria-modal={ariaModal}
      aria-label={ariaLabel}
      aria-labelledby={ariaLabelledBy}
      className={`fixed inset-0 ${zIndexClass} overflow-y-auto overscroll-contain ${backdropClassName}`}
    >
      <div
        onMouseDown={handleBackdropMouseDown}
        className={`flex min-h-full w-full items-start justify-center p-3 sm:items-center sm:p-5 ${innerClassName}`}
      >
        {children}
      </div>
    </div>,
    document.body
  );
};
