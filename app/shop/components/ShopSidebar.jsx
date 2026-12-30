"use client";

import { useEffect, useState } from "react";

const sectionClass =
  "bg-white dark:bg-gray-800 p-5 rounded-xl border border-gray-200/80 dark:border-gray-700";
const titleClass = "font-bold text-lg text-gray-900 dark:text-gray-100 mb-4";

function OptionList({ title, options, value, onSelect, allLabel }) {
  if (!options?.length) return null;
  return (
    <div className={sectionClass}>
      <h3 className={titleClass}>{title}</h3>
      <ul className="space-y-2">
        <li>
          <button
            type="button"
            onClick={() => onSelect(null)}
            className={`text-sm hover:text-blue-600 ${!value ? "font-semibold text-blue-600" : "text-gray-600 dark:text-gray-400"}`}
          >
            {allLabel}
          </button>
        </li>
        {options.map((option) => {
          const id = typeof option === "string" ? option : option.id;
          const name = typeof option === "string" ? option : option.name;
          return (
            <li key={id}>
              <button
                type="button"
                onClick={() => onSelect(id)}
                aria-pressed={value === id}
                className={`text-sm block w-full text-left hover:text-blue-600 ${
                  value === id
                    ? "font-semibold text-blue-600 dark:text-blue-400"
                    : "text-gray-600 dark:text-gray-400"
                }`}
              >
                {name}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function PriceFilter({ filters, onFilterChange }) {
  const [localRange, setLocalRange] = useState(filters.priceRange);
  useEffect(() => setLocalRange(filters.priceRange), [filters.priceRange]);

  return (
    <div className={sectionClass}>
      <h3 className={titleClass}>Price (Rs.)</h3>
      <div className="flex items-center gap-3">
        <label className="flex-1 text-sm text-gray-500">
          From
          <input
            type="number"
            min="0"
            value={localRange[0]}
            onChange={(e) =>
              setLocalRange([Math.max(0, parseInt(e.target.value) || 0), localRange[1]])
            }
            className="w-full mt-1 p-2 border border-gray-200 dark:border-gray-600 rounded-lg bg-[#F7F8FA] dark:bg-gray-700 text-gray-900 dark:text-gray-100"
          />
        </label>
        <label className="flex-1 text-sm text-gray-500">
          To
          <input
            type="number"
            min="0"
            value={localRange[1]}
            onChange={(e) =>
              setLocalRange([localRange[0], Math.max(0, parseInt(e.target.value) || 0)])
            }
            className="w-full mt-1 p-2 border border-gray-200 dark:border-gray-600 rounded-lg bg-[#F7F8FA] dark:bg-gray-700 text-gray-900 dark:text-gray-100"
          />
        </label>
      </div>
      <button
        type="button"
        onClick={() => {
          const [min, max] = localRange;
          if (max > min) onFilterChange({ priceRange: [min, max] });
        }}
        className="w-full mt-4 bg-blue-500/10 text-blue-600 dark:text-blue-400 font-semibold py-2.5 rounded-lg hover:bg-blue-500/20"
      >
        Apply Price
      </button>
    </div>
  );
}

export default function ShopSidebar({
  filters,
  onFilterChange,
  onClearFilters,
  categories,
  brands,
  sizes = [],
  colors = [],
}) {
  return (
    <div className="space-y-6">
      <div className={sectionClass}>
        <h3 className={titleClass}>Offers & Availability</h3>
        <label className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300 mb-3 cursor-pointer">
          <input
            type="checkbox"
            checked={!!filters.saleOnly}
            onChange={(e) => onFilterChange({ saleOnly: e.target.checked })}
            className="w-4 h-4"
          />
          On sale only
        </label>
        {[
          [null, "All products"],
          ["in-stock", "In stock"],
          ["out-of-stock", "Out of stock"],
        ].map(([value, label]) => (
          <label
            key={label}
            className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300 mb-2 cursor-pointer"
          >
            <input
              type="radio"
              name="availability"
              checked={filters.availability === value}
              onChange={() => onFilterChange({ availability: value })}
              className="w-4 h-4"
            />
            {label}
          </label>
        ))}
        <button
          type="button"
          onClick={onClearFilters}
          className="w-full mt-3 bg-blue-500/10 text-blue-600 dark:text-blue-400 font-semibold py-2.5 rounded-lg hover:bg-blue-500/20"
        >
          Clear All Filters
        </button>
      </div>

      <PriceFilter filters={filters} onFilterChange={onFilterChange} />
      <OptionList
        title="Categories"
        options={categories}
        value={filters.category}
        onSelect={(category) => onFilterChange({ category })}
        allLabel="All Categories"
      />
      <OptionList
        title="Brands"
        options={brands}
        value={filters.brand}
        onSelect={(brand) => onFilterChange({ brand })}
        allLabel="All Brands"
      />
      <OptionList
        title="Size"
        options={sizes}
        value={filters.size}
        onSelect={(size) => onFilterChange({ size })}
        allLabel="All Sizes"
      />
      <OptionList
        title="Colour"
        options={colors}
        value={filters.color}
        onSelect={(color) => onFilterChange({ color })}
        allLabel="All Colours"
      />
    </div>
  );
}
