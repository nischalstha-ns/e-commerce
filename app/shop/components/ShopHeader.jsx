"use client";

import { Search, ChevronDown } from "lucide-react";
import { useEffect, useState } from "react";

const FilterDropdown = ({ label, value, options, onSelect, placeholder = "any" }) => {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        aria-expanded={isOpen}
        className="flex items-center justify-between w-full px-3 py-2.5 bg-[#F7F8FA] dark:bg-gray-700 border border-gray-200/80 dark:border-gray-600 rounded-lg text-sm"
      >
        <span className="truncate">
          <span className="text-gray-500 dark:text-gray-400 mr-1.5">{label}:</span>
          <span className="font-medium text-gray-700 dark:text-gray-200">
            {value || placeholder}
          </span>
        </span>
        <ChevronDown className="w-4 h-4 ml-2 text-gray-400 shrink-0" />
      </button>
      {isOpen && (
        <>
          <div className="fixed inset-0 z-10" onClick={() => setIsOpen(false)} />
          <div className="absolute top-full left-0 right-0 mt-1 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-600 rounded-lg shadow-lg z-20 max-h-48 overflow-y-auto">
            <button
              type="button"
              onClick={() => {
                onSelect(null);
                setIsOpen(false);
              }}
              className="w-full px-3 py-2 text-left text-sm hover:bg-gray-50 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-200"
            >
              All {label}s
            </button>
            {options?.map((option) => (
              <button
                type="button"
                key={option.id}
                onClick={() => {
                  onSelect(option.id);
                  setIsOpen(false);
                }}
                className="w-full px-3 py-2 text-left text-sm hover:bg-gray-50 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-200"
              >
                {option.name}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
};

export default function ShopHeader({
  searchTerm,
  onSearch,
  sortBy,
  onSortChange,
  categories,
  brands,
  filters,
  onFilterChange,
}) {
  const [localSearch, setLocalSearch] = useState(searchTerm || "");
  useEffect(() => setLocalSearch(searchTerm || ""), [searchTerm]);

  const selectedCategory = categories?.find((c) => c.id === filters.category);
  const selectedBrand = brands?.find((b) => b.id === filters.brand);
  const sortOptions = [
    { value: "newest", label: "Newest" },
    { value: "price-low", label: "Price: Low to High" },
    { value: "price-high", label: "Price: High to Low" },
    { value: "name", label: "Name: A to Z" },
    { value: "rating", label: "Highest Rated" },
  ];

  return (
    <header className="bg-white dark:bg-gray-800 p-4 rounded-xl border border-gray-200/80 dark:border-gray-700 flex-1">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
        <form
          className="relative lg:col-span-4"
          onSubmit={(e) => {
            e.preventDefault();
            onSearch(localSearch);
          }}
        >
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-5 w-5 text-gray-400" />
          <input
            type="search"
            placeholder="Search name, SKU, category..."
            value={localSearch}
            onChange={(e) => {
              setLocalSearch(e.target.value);
              onSearch(e.target.value);
            }}
            aria-label="Search products"
            className="w-full bg-[#F7F8FA] dark:bg-gray-700 border border-gray-200/80 dark:border-gray-600 rounded-lg py-2.5 pl-10 pr-4 focus:outline-none focus:ring-2 focus:ring-blue-500 text-sm text-gray-900 dark:text-gray-100"
          />
        </form>
        <div className="lg:col-span-8 grid grid-cols-2 md:grid-cols-3 gap-4">
          <FilterDropdown
            label="Category"
            value={selectedCategory?.name}
            options={categories}
            onSelect={(category) => onFilterChange({ category })}
          />
          <FilterDropdown
            label="Brand"
            value={selectedBrand?.name}
            options={brands}
            onSelect={(brand) => onFilterChange({ brand })}
          />
          <FilterDropdown
            label="Sort"
            value={sortOptions.find((o) => o.value === sortBy)?.label}
            options={sortOptions.map((o) => ({ id: o.value, name: o.label }))}
            onSelect={(value) => onSortChange(value || "newest")}
            placeholder="Newest"
          />
        </div>
      </div>
    </header>
  );
}
