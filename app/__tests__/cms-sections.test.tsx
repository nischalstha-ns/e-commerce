import React from "react";
import { render, screen } from "@testing-library/react";
// ProductCard pulls lucide-react ESM, which this jest setup cannot parse;
// the grid wiring is what is under test here.
jest.mock("../shop/components/ProductCard", () => ({
  __esModule: true,
  default: ({ product }: any) => <div>{product.name}</div>,
}));
import CmsSections from "@/app/components/CmsSections.jsx";
import StorefrontFooter from "@/app/components/StorefrontFooter.jsx";

describe("CmsSections rendering", () => {
  test("renders all block types, escapes markup, strips unsafe CTA", () => {
    const { container } = render(
      <CmsSections
        products={[
          { id: "p1", name: "Blue Shirt", price: 999, stock: 3, status: "active", categoryName: "Shirts" },
        ]}
        sections={[
          { id: "h", type: "hero", heading: "<script>alert(1)</script>", body: "Welcome",
            ctaLabel: "Evil", ctaUrl: "javascript:alert(1)", visible: true },
          { id: "t", type: "text", heading: "Our story", body: "Para one\n\nPara two", visible: true },
          { id: "b", type: "banner", heading: "Sale", body: "Up to 50% off",
            ctaLabel: "Shop sale", ctaUrl: "/shop?sale=1", visible: true },
          { id: "q", type: "testimonial", body: "Great quality!", author: "Sita", visible: true },
          { id: "g", type: "product-grid", heading: "Featured", productRefs: "p1", columns: 4, visible: true },
          { id: "x", type: "text", heading: "Hidden block", body: "nope", visible: false },
        ]}
      />
    );
    // Markup is inert text, never an element.
    expect(container.querySelector("script")).toBeNull();
    expect(screen.getByText("<script>alert(1)</script>")).toBeTruthy();
    expect(screen.queryByText("Evil")).toBeNull();
    expect(screen.getByText("Our story")).toBeTruthy();
    expect(screen.getByText("Para two")).toBeTruthy();
    expect(screen.getByText("Shop sale").getAttribute("href")).toBe("/shop?sale=1");
    expect(screen.getByText(/Great quality!/)).toBeTruthy();
    expect(screen.getByText(/Sita/)).toBeTruthy();
    expect(screen.getByText("Blue Shirt")).toBeTruthy();
    expect(screen.queryByText("Hidden block")).toBeNull();
  });

  test("footer renders default menu links when settings/menus is absent", () => {
    render(<StorefrontFooter />);
    expect(screen.getByText("Quick Links")).toBeTruthy();
    expect(screen.getByText("Shipping & Delivery").getAttribute("href")).toBe("/shipping");
    expect(screen.getByText("Returns & Exchange").getAttribute("href")).toBe("/returns");
  });
});
