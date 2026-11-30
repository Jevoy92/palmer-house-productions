import {
  PRODUCTION_CONTRACT_TERMS,
  PRODUCTION_TERM_DISCOUNTS,
  type ProductionContractTerm,
} from "@/lib/production-contracts";

export function ProductionContractPicker({
  value,
  onChange,
  disabled = false,
}: {
  value?: ProductionContractTerm;
  onChange: (term: ProductionContractTerm) => void;
  disabled?: boolean;
}) {
  return (
    <fieldset className="pc-contract-picker" id="pc-contract" tabIndex={-1} disabled={disabled}>
      <legend>Choose your production commitment</legend>
      <p>
        Build a consistent library over 3, 6 or 12 months. Save 10%, 15% or 20% on production scope.
        Add-ons, tax and travel are separate.
      </p>
      <div className="pc-contract-options">
        {PRODUCTION_CONTRACT_TERMS.map((term) => (
          <label key={term} data-selected={value === term}>
            <input
              type="radio"
              name="production-contract"
              value={term}
              checked={value === term}
              onChange={() => onChange(term)}
            />
            <strong>
              {term} months · {PRODUCTION_TERM_DISCOUNTS[term] * 100}% off
            </strong>
            <span>
              {term === 3
                ? "Build your foundation"
                : term === 6
                  ? "Find your rhythm"
                  : "Plan the year"}
            </span>
          </label>
        ))}
      </div>
      <small>
        Custom builds stay in your plan. This choice is a request, not a signed contract or payment
        authorization.
      </small>
    </fieldset>
  );
}
