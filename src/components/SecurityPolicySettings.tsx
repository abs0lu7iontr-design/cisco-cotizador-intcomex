// ============================================================================
// CISCO AUTOMATED - ADMIN SECURITY POLICY SETTINGS BRIDGE
// Reutiliza el Panel Maestro de Seguridad (con verificación obligatoria por
// código de correo antes de desactivar o relajar controles) dentro de Settings.
// ============================================================================

import React from 'react';
import { AdminSecurityMasterPanel } from './AdminSecurityMasterPanel';

export const SecurityPolicySettings: React.FC = () => {
  return <AdminSecurityMasterPanel compact />;
};
