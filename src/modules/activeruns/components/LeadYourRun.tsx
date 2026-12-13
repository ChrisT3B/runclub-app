import React, { useState, useEffect } from 'react';
import { useAuth } from '../../auth/context/AuthContext';
import { ScheduledRunsService, ScheduledRun } from '../../admin/services/scheduledRunsService';
import { BookingService } from '../../admin/services/bookingService';
import { supabase } from '../../../services/supabase';
import { IncidentReportModal } from '../../incidents/components/IncidentReportModal';
import { IncidentService } from '../../incidents/services/IncidentService';

interface LeadYourRunProps {
  onNavigateToAttendance?: (runId: string, runTitle: string) => void;
}

interface BookingWithMember {
  id: string;
  member_id: string;
  booking_date: string;
  cancelled_at?: string;
  booking_type?: string;
  member_name: string;
  member_email: string;
  member_phone?: string;
}

export const LeadYourRun: React.FC<LeadYourRunProps> = ({ onNavigateToAttendance }) => {
  const { state } = useAuth();
  const [assignedRuns, setAssignedRuns] = useState<ScheduledRun[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [statusUpdating, setStatusUpdating] = useState<string | null>(null);
  const [selectedRunBookings, setSelectedRunBookings] = useState<BookingWithMember[] | null>(null);
  const [loadingBookings, setLoadingBookings] = useState(false);
  const [reportIncidentRunIds, setReportIncidentRunIds] = useState<string[]>([]);
  const [incidentRun, setIncidentRun] = useState<{ id: string; title: string; completeOnSave: boolean } | null>(null);

  useEffect(() => {
    loadAssignedRuns();
  }, [state.user]);

  const loadAssignedRuns = async () => {
    if (!state.user?.id) {
      setLoading(false);
      return;
    }

    try {
      setLoading(true);
      setError('');
      
      // Get all runs and filter for assigned ones
      const allRuns = await ScheduledRunsService.getScheduledRuns();
      
     // console.log('🔍 Current user ID:', state.user.id);
     // console.log('🔍 Current user access level:', state.member?.access_level);
      
      // Filter runs where current user is assigned as LIRF
      const myAssignedRuns = allRuns.filter(run => {
        const isAssigned = run.assigned_lirf_1 === state.user?.id ||
                            run.assigned_lirf_2 === state.user?.id ||
                            run.assigned_lirf_3 === state.user?.id;

       // console.log('🔍 Checking run assignment:', {
          //  title: run.run_title,
          //  runId: run.id,
          //  lirf1: run.assigned_lirf_1,
          //  lirf2: run.assigned_lirf_2,
          //  lirf3: run.assigned_lirf_3,
          //  currentUserId: state.user?.id,
          //  isMatch: isAssigned
        //});

        return isAssigned;
      });

    //  console.log('🔍 Found assigned runs:', myAssignedRuns.length);
      
      // Add booking counts to each run
     // console.log('🔍 Starting booking fetch for', myAssignedRuns.length, 'runs');
      
      const runsWithBookings = await Promise.all(
        myAssignedRuns.map(async (run) => {
       //   console.log(`🔍 Fetching bookings for run ${index + 1}:`, run.id, run.run_title);
          
          try {
            const bookings = await BookingService.getRunBookings(run.id);
            const activeBookings = bookings.filter(b => !b.cancelled_at);
            
            //console.log('🔍 Booking data for run:', {
            //  runId: run.id,
            //  title: run.run_title,
            //  allBookings: bookings.length,
            //  activeBookings: activeBookings.length,
            //  bookings: bookings.map(b => ({
            //    id: b.id,
            //    member_id: b.member_id,
            //    cancelled_at: b.cancelled_at
            //  }))
           // });
            
            return {
              ...run,
              bookings_count: activeBookings.length,
              bookings: activeBookings
            };
          } catch (error) {
            console.error('❌ Error getting bookings for run:', run.id, error);
            return {
              ...run,
              bookings_count: 0,
              bookings: []
            };
          }
        })
      );
      
     // console.log('🔍 Finished booking fetch, final data:', runsWithBookings.map(r => ({
     //   id: r.id,
     //   title: r.run_title,
     //   bookings_count: r.bookings_count
     // })));

      // Filter for today and future runs, plus completed runs from today
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const todayString = today.toISOString().split('T')[0];
      
     // console.log('🔍 Today for comparison:', todayString);
      
      const relevantRuns = runsWithBookings.filter(run => {
        const runDate = new Date(run.run_date + 'T12:00:00'); // Add noon to avoid timezone issues
        runDate.setHours(0, 0, 0, 0);
        
        const isToday = run.run_date === todayString;
        const isFuture = run.run_date > todayString;
        const isInProgress = run.run_status === 'in_progress';
        const isCompletedToday = run.run_status === 'completed' && isToday;
        
        const shouldShow = isFuture || isInProgress || isCompletedToday || isToday;
        
       // console.log('🔍 Date filtering:', {
        //  title: run.run_title,
        //  runDate: run.run_date,
        //  runDateParsed: runDate.toISOString().split('T')[0],
        //  today: todayString,
        //  status: run.run_status,
        //  isToday,
        //  isFuture,
        //  isInProgress,
        //  isCompletedToday,
        //  shouldShow
       // });
        
        return shouldShow;
      });

      // Sort by date and time
      relevantRuns.sort((a, b) => {
        const dateA = new Date(`${a.run_date}T${a.run_time}`);
        const dateB = new Date(`${b.run_date}T${b.run_time}`);
        return dateA.getTime() - dateB.getTime();
      });

      //console.log('🔍 Final assigned runs loaded:', relevantRuns.map(run => ({
      //  id: run.id,
       // title: run.run_title,
      //  date: run.run_date,
      //  status: run.run_status,
      //  bookings_count: run.bookings_count,
      //  assigned_lirfs: [run.assigned_lirf_1, run.assigned_lirf_2, run.assigned_lirf_3].filter(Boolean)
      //})));

      setAssignedRuns(relevantRuns);
    } catch (err: any) {
      console.error('Failed to load assigned runs:', err);
      setError(err.message || 'Failed to load your assigned runs');
    } finally {
      setLoading(false);
    }
  };

  const loadRunBookings = async (runId: string) => {
    try {
      setLoadingBookings(true);
      
      // Get bookings for the run
      const bookings = await BookingService.getRunBookings(runId);
      const activeBookings = bookings.filter((b: any) => !b.cancelled_at);
      
      // Get member details for each booking
      const bookingsWithMembers = await Promise.all(
        activeBookings.map(async (booking: any) => {
          try {
            const { data: member, error } = await supabase
              .from('members')
              .select('id, full_name, email, phone')
              .eq('id', booking.member_id)
              .single();
            
            if (error) {
              console.error('Error fetching member:', error);
              return {
                ...booking,
                member_name: 'Unknown Member',
                member_email: '',
                member_phone: ''
              };
            }
            
            return {
              ...booking,
              member_name: member.full_name || 'Unknown Member',
              member_email: member.email || '',
              member_phone: member.phone || ''
            };
          } catch (error) {
            console.error('Error processing member booking:', error);
            return {
              ...booking,
              member_name: 'Unknown Member',
              member_email: '',
              member_phone: ''
            };
          }
        })
      );
      
      setSelectedRunBookings(bookingsWithMembers);
    } catch (error) {
      console.error('Failed to load run bookings:', error);
      setError('Failed to load bookings for this run');
    } finally {
      setLoadingBookings(false);
    }
  };

  const updateRunStatus = async (runId: string, newStatus: 'in_progress' | 'completed') => {
    if (!state.user?.id) return;

    try {
      setStatusUpdating(runId);
      setError('');

      // Update run status in database
      await ScheduledRunsService.updateRunStatus(runId, newStatus);
      
      // Refresh the runs list
      await loadAssignedRuns();
      
      // Auto-navigate to attendance when starting a run
      if (newStatus === 'in_progress') {
        console.log('🎯 Auto-navigating to attendance for run:', runId);
        const run = assignedRuns.find(r => r.id === runId);
        if (run && onNavigateToAttendance) {
          // Small delay to allow UI to update
          setTimeout(() => {
            onNavigateToAttendance(runId, run.run_title);
          }, 500);
        }
      }
      
    } catch (err: any) {
      console.error('Failed to update run status:', err);
      setError(err.message || 'Failed to update run status');
    } finally {
      setStatusUpdating(null);
    }
  };

  const toggleReportIncident = (runId: string) => {
    setReportIncidentRunIds(prev =>
      prev.includes(runId) ? prev.filter(id => id !== runId) : [...prev, runId]
    );
  };

  // Unticked: Complete Run is unchanged. Ticked: the report form opens first
  // with the run still in progress; saving the report then completes the run,
  // and cancelling leaves it in progress.
  const handleCompleteRun = (run: ScheduledRun) => {
    if (reportIncidentRunIds.includes(run.id)) {
      setIncidentRun({ id: run.id, title: run.run_title, completeOnSave: true });
      return;
    }
    updateRunStatus(run.id, 'completed');
  };

  // Used by the report form. Calls the service directly so the list does not
  // reload (and unmount the form) until the form closes.
  const completeRunForIncident = (runId: string) => async (): Promise<boolean> => {
    try {
      await ScheduledRunsService.updateRunStatus(runId, 'completed');
      return true;
    } catch (err) {
      console.error('Failed to complete run:', err);
      return false;
    }
  };

  const handleIncidentClose = (runCompleted: boolean) => {
    const runId = incidentRun?.id;
    setIncidentRun(null);
    if (runCompleted && runId) {
      setReportIncidentRunIds(prev => prev.filter(id => id !== runId));
      loadAssignedRuns();
    }
  };

  const formatDate = (dateString: string) => {
    // Add noon time to avoid timezone issues
    return new Date(dateString + 'T12:00:00').toLocaleDateString('en-GB', {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric'
    });
  };

  const formatTime = (timeString: string) => {
    return new Date(`2000-01-01T${timeString}`).toLocaleTimeString('en-GB', {
      hour: '2-digit',
      minute: '2-digit'
    });
  };

  const formatBookingDate = (dateString: string) => {
    return new Date(dateString).toLocaleDateString('en-GB', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  };

  const getRunStatusBadge = (status: string) => {
    const statusConfig = {
      scheduled: { modifier: 'scheduled', text: 'Scheduled' },
      in_progress: { modifier: 'in-progress', text: 'In Progress' },
      completed: { modifier: 'completed', text: 'Completed' },
      cancelled: { modifier: 'cancelled', text: 'Cancelled' }
    };

    const config = statusConfig[status as keyof typeof statusConfig] || statusConfig.scheduled;

    return (
      <span className={`lead-run__badge lead-run__badge--${config.modifier}`}>
        {config.text}
      </span>
    );
  };

  const isRunToday = (dateString: string) => {
    const runDate = new Date(dateString + 'T12:00:00'); // Add noon to avoid timezone issues
    const today = new Date();
    return runDate.toDateString() === today.toDateString();
  };

  const canStartRun = (run: ScheduledRun) => {
    return run.run_status === 'scheduled' && isRunToday(run.run_date);
  };

  const canManageAttendance = (run: ScheduledRun) => {
    return run.run_status === 'in_progress';
  };

  const canCompleteRun = (run: ScheduledRun) => {
    return run.run_status === 'in_progress';
  };

  const canViewBookings = (run: ScheduledRun) => {
    return run.run_status === 'scheduled' || run.run_status === 'in_progress';
  };

  if (loading) {
    return (
      <div className="attendance-loading">
        <div>Loading your assigned runs...</div>
      </div>
    );
  }

  return (
    <div>
      <div className="page-header">
        <h1 className="page-title">🏃‍♂️ Lead Your Runs</h1>
        <p className="page-description">Manage runs you're assigned to lead</p>
      </div>

      {error && (
        <div className="attendance-error">
          {error}
        </div>
      )}

      {assignedRuns.length === 0 ? (
        <div className="card">
          <div className="card-content lead-run-empty">
            <div className="attendance-empty__icon">🏃‍♂️</div>
            <h3 className="lead-run-empty__title">No Assigned Runs</h3>
            <p className="lead-run-empty__text">
              You don't have any runs assigned to you at the moment.
            </p>
            <p className="lead-run-empty__hint">
              Check with admins or assign yourself to runs from the Scheduled Runs page.
            </p>
          </div>
        </div>
      ) : (
        <div className="lead-run-list">
          {assignedRuns.map((run) => (
            <div key={run.id} className="card">
              <div className="card-header">
                <div className="lead-run__header">
                  <div>
                    <h3 className="card-title">{run.run_title}</h3>
                    <p className="lead-run__date">
                      📅 {formatDate(run.run_date)} at {formatTime(run.run_time)}
                    </p>
                  </div>
                  {getRunStatusBadge(run.run_status)}
                </div>
              </div>

              <div className="card-content">
                <div className="lead-run__details">
                  <div>
                    <div className="lead-run__label">
                      Meeting Point:
                    </div>
                    <div className="lead-run__value">📍 {run.meeting_point}</div>
                  </div>

                  <div>
                    <div className="lead-run__label">
                      Distance:
                    </div>
                    <div className="lead-run__value">🏃‍♂️ {run.approximate_distance}</div>
                  </div>

                  <div>
                    <div className="lead-run__label">
                      Participants:
                    </div>
                    <div className="lead-run__value">
                      👥 {run.bookings_count || 0} / {run.max_participants}
                    </div>
                  </div>
                </div>

                {canCompleteRun(run) && (
                  <label className="incident-tick lead-run__incident-tick">
                    <input
                      type="checkbox"
                      className="incident-tick__input"
                      checked={reportIncidentRunIds.includes(run.id)}
                      onChange={() => toggleReportIncident(run.id)}
                    />
                    Report an incident
                  </label>
                )}

                {/* Action Buttons — square tiles, then Complete Run full width */}
                <div className="attendance-actions">
                  <div className="attendance-actions__tiles">
                    {canViewBookings(run) && (
                      <button
                        className="action-btn action-btn--primary attendance-actions__tile"
                        onClick={() => loadRunBookings(run.id)}
                        disabled={loadingBookings}
                      >
                        <span className="attendance-actions__icon">{loadingBookings ? '⏳' : '👥'}</span>
                        <span className="attendance-actions__label">{loadingBookings ? 'Loading...' : `View Bookings (${run.bookings_count || 0})`}</span>
                      </button>
                    )}

                    {canStartRun(run) && (
                      <button
                        className="action-btn action-btn--primary attendance-actions__tile"
                        onClick={() => updateRunStatus(run.id, 'in_progress')}
                        disabled={statusUpdating === run.id}
                      >
                        <span className="attendance-actions__icon">{statusUpdating === run.id ? '⏳' : '▶️'}</span>
                        <span className="attendance-actions__label">{statusUpdating === run.id ? 'Starting...' : 'Start Run'}</span>
                      </button>
                    )}

                    {canManageAttendance(run) && (
                      <button
                        className="action-btn action-btn--primary attendance-actions__tile"
                        onClick={() => onNavigateToAttendance?.(run.id, run.run_title)}
                      >
                        <span className="attendance-actions__icon">📝</span>
                        <span className="attendance-actions__label">Manage Attendance</span>
                      </button>
                    )}
                  </div>

                  {canCompleteRun(run) && (
                    <button
                      className="action-btn action-btn--success attendance-actions__complete"
                      onClick={() => handleCompleteRun(run)}
                      disabled={statusUpdating === run.id}
                    >
                      {statusUpdating === run.id ? '⏳' : '✅'}
                      {statusUpdating === run.id ? 'Completing...' : 'Complete Run'}
                    </button>
                  )}

                  {run.run_status === 'completed' && (
                    <div className="action-status attendance-actions__status">
                      ✅ Run completed
                      {run.completed_at && (
                        <span className="attendance-actions__status-time">
                          at {new Date(run.completed_at).toLocaleTimeString('en-GB')}
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {run.run_status === 'in_progress' && run.started_at && (
                  <div className="lead-run__started">
                    🏃‍♂️ Run started at {new Date(run.started_at).toLocaleTimeString('en-GB')}
                  </div>
                )}

                {run.run_status === 'completed' && IncidentService.hasDraft(run.id) && (
                  <button
                    type="button"
                    className="btn btn-secondary incident-resume lead-run__resume"
                    onClick={() => setIncidentRun({ id: run.id, title: run.run_title, completeOnSave: false })}
                  >
                    Resume unsaved incident report
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Bookings Modal */}
      {selectedRunBookings && (
        <div className="bookings-modal">
          <div className="bookings-modal__panel">
            {/* Modal Header */}
            <div className="bookings-modal__header">
              <div>
                <h3 className="bookings-modal__title">
                  👥 Run Bookings
                </h3>
                <p className="bookings-modal__subtitle">
                  {selectedRunBookings.length} member{selectedRunBookings.length !== 1 ? 's' : ''} booked
                </p>
              </div>
              <button
                onClick={() => setSelectedRunBookings(null)}
                className="bookings-modal__close"
              >
                ✕
              </button>
            </div>

            {/* Modal Content */}
            <div className="bookings-modal__body">
              {selectedRunBookings.length === 0 ? (
                <div className="attendance-empty">
                  <div className="attendance-empty__icon">👥</div>
                  <h4 className="attendance-empty__title">No Bookings Yet</h4>
                  <p className="attendance-empty__text">No members have booked this run yet.</p>
                </div>
              ) : (
                <div className="bookings-modal__list">
                  {selectedRunBookings.map((booking) => (
                    <div
                      key={booking.id}
                      className="bookings-modal__row"
                    >
                      <div className="bookings-modal__info">
                        <div className="bookings-modal__name">
                          {booking.member_name}
                          {booking.booking_type === 'c25k_participant' && (
                            <span className="attendance-badge attendance-badge--c25k">
                              C25k
                            </span>
                          )}
                          {booking.booking_type === 'buddy' && (
                            <span className="attendance-badge attendance-badge--buddy">
                              Buddy
                            </span>
                          )}
                          {booking.booking_type === 'with_dog' && (
                            <span
                              title="Bringing a dog"
                              aria-label="Bringing a dog"
                              className="attendance-badge attendance-badge--dog"
                            >
                              🐕 Dog
                            </span>
                          )}
                        </div>
                        <div className="bookings-modal__contact">
                          📧 {booking.member_email}
                        </div>
                        {booking.member_phone && (
                          <div className="bookings-modal__contact">
                            📱 {booking.member_phone}
                          </div>
                        )}
                      </div>
                      <div className="bookings-modal__meta">
                        <div className="bookings-modal__booked">
                          ✅ Booked
                        </div>
                        <div className="bookings-modal__date">
                          {formatBookingDate(booking.booking_date)}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Modal Actions */}
              <div className="bookings-modal__actions">
                <button
                  onClick={() => setSelectedRunBookings(null)}
                  className="btn btn-primary bookings-modal__done"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {incidentRun && (
        <IncidentReportModal
          key={incidentRun.id}
          isOpen
          runId={incidentRun.id}
          runTitle={incidentRun.title}
          completeRun={incidentRun.completeOnSave ? completeRunForIncident(incidentRun.id) : undefined}
          onClose={handleIncidentClose}
        />
      )}
    </div>
  );
};