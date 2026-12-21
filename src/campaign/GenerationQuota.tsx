export type GenerationQuotaProps = {
  /** Max images this employee may generate (employee override or event default). */
  limit: number;
  /** Images already generated. */
  generated: number;
  /** Attempts reserved but not finished; they already count against the limit. */
  pending: number;
  className?: string;
};

/** "Còn X lượt tạo ảnh" with one dot per slot (used · in progress · left). */
export function GenerationQuota({ limit, generated, pending, className = "" }: GenerationQuotaProps) {
  const used = Math.min(limit, generated), inFlight = Math.min(Math.max(0, limit - used), pending);
  const remaining = Math.max(0, limit - used - inFlight);
  const text = remaining > 0 ? <>Còn <strong>{remaining}</strong> lượt tạo ảnh</> : <>Bạn đã dùng hết lượt tạo ảnh</>;
  return <div className={`campaign-quota ${remaining ? "" : "is-empty"} ${className}`.trim()}>
    {limit > 0 && limit <= 10 && <span className="campaign-quota-dots" aria-hidden="true">
      {Array.from({ length: limit }, (_, index) => <span key={index} className={index < used ? "is-used" : index < used + inFlight ? "is-pending" : "is-left"} />)}
    </span>}
    <p>{text}{inFlight > 0 && <small> · {inFlight} lượt đang xử lý</small>}</p>
  </div>;
}
