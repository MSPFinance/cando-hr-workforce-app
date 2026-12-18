export default function OperationalCenter({
  stats,
  canOpen,
  onNavigate,
  actionsOverride
}) {
  const actions = (actionsOverride || [
    {
      key: "manager",
      title: "Leave approvals",
      icon: "01",
      value: stats?.pendingRequests,
      description: "Pending leave requests"
    },
    {
      key: "time",
      title: "Time approvals",
      icon: "02",
      value: stats?.payrollExceptions,
      description: "Pending visible time records"
    },
    {
      key: "payroll",
      title: "Payroll",
      icon: "03",
      description: "Reconcile your pay period"
    },
    {
      key: "schedule",
      title: "Schedules",
      icon: "04",
      description: "Review workforce assignments"
    }
  ]).filter(action => canOpen(action.key));

  if (!actions.length) return null;

  return (
    <section
      className="mgOperationalCenter"
      aria-label="Operational action center"
    >
      <div className="mgSectionHeading">
        <h2>Operational action center</h2>
        <p>Review outstanding work and access key workflows.</p>
      </div>

      <div className="mgActionGrid">
        {actions.map(action => (
          <button
            type="button"
            className="mgActionCard"
            key={action.key}
            onClick={() => onNavigate(action.key)}
          >
            <div className="mgActionTop">
              <span className="mgActionIndex">
                {action.icon}
              </span>
              <span aria-hidden="true">↗</span>
            </div>

            <strong>{action.title}</strong>

            {Number.isFinite(action.value) && (
              <span className="mgActionValue">
                {action.value}
              </span>
            )}

            <span className="mgActionDescription">
              {action.description}
            </span>

            <span className="mgActionLink">
              Open workspace →
            </span>
          </button>
        ))}
      </div>

      <small className="mgActionFootnote">
        Counts reflect currently available application
        records and are not certified payroll totals.
      </small>
    </section>
  );
}
