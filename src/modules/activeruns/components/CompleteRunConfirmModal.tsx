import React, { useState } from 'react';
import { X } from 'lucide-react';

interface CompleteRunConfirmModalProps {
  runTitle: string;
  completing: boolean;
  error: string;
  /** Called with whether "Report an incident" is ticked. */
  onConfirm: (reportIncident: boolean) => void;
  onCancel: () => void;
}

// Confirmation before completing a run from Manage Attendance, with the
// option to report an incident. Stays open on failure so the leader can retry.
export const CompleteRunConfirmModal: React.FC<CompleteRunConfirmModalProps> = ({
  runTitle,
  completing,
  error,
  onConfirm,
  onCancel
}) => {
  const [reportIncident, setReportIncident] = useState(false);

  return (
    <div className="modal-overlay">
      <div
        className="modal-content complete-run-confirm"
        role="dialog"
        aria-modal="true"
        aria-labelledby="complete-run-confirm-title"
      >
        <div className="modal-header">
          <h3 id="complete-run-confirm-title" className="modal-title">Complete this run?</h3>
          <button
            type="button"
            onClick={onCancel}
            className="modal-close-btn"
            aria-label="Close"
            disabled={completing}
          >
            <X size={20} />
          </button>
        </div>

        <div className="complete-run-confirm__body">
          <p className="complete-run-confirm__text">
            <strong>{runTitle}</strong> will be marked as completed. Attendance is already saved.
          </p>

          <label className="incident-tick">
            <input
              type="checkbox"
              className="incident-tick__input"
              checked={reportIncident}
              onChange={() => setReportIncident(prev => !prev)}
              disabled={completing}
            />
            Report an incident
          </label>
          {reportIncident && (
            <p className="incident-form__hint">
              You will fill in the report first. The run is completed when you save it.
            </p>
          )}

          {error && <div className="incident-form__error" role="alert">{error}</div>}

          <div className="incident-form__actions">
            <button type="button" className="btn btn-secondary" onClick={onCancel} disabled={completing}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => onConfirm(reportIncident)}
              disabled={completing}
            >
              {completing
                ? 'Completing...'
                : reportIncident
                  ? 'Continue to report'
                  : error
                    ? 'Try again'
                    : 'Complete Run'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default CompleteRunConfirmModal;
