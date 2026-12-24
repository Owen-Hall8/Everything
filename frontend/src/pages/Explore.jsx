
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";

const categories = [
  "All",
  "Movie",
  "Book",
  "Restaurant",
  "Food & Drink",
  "Music",
  "Video Game",
  "Product",
  "Other",
];

function Explore() {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("All");
  const [items, setItems] = useState([]);
  const [popularItems, setPopularItems] = useState([]);
  const [loading, setLoading] = useState(false);
  const [popularLoading, setPopularLoading] = useState(true);
  const [error, setError] = useState("");
  const [popularError, setPopularError] = useState("");
  const [hasSearched, setHasSearched] = useState(false);

  useEffect(() => {
    async function fetchPopularItems() {
      try {
        const response = await fetch(
          "http://127.0.0.1:8000/items/popular?limit=12"
        );

        if (!response.ok) {
          throw new Error("Unable to load popular items.");
        }

        const data = await response.json();
        setPopularItems(data);
      } catch (err) {
        setPopularError(err.message);
      } finally {
        setPopularLoading(false);
      }
    }

    fetchPopularItems();
  }, []);

  async function searchItems(event) {
    event.preventDefault();

    const searchTerm = query.trim();

    if (searchTerm.length < 2) {
      setError("Enter at least 2 characters to search.");
      setItems([]);
      setHasSearched(false);
      return;
    }

    setLoading(true);
    setError("");
    setHasSearched(true);

    try {
      const params = new URLSearchParams({
        q: searchTerm,
        limit: "50",
      });

      if (category !== "All") {
        params.set("category", category);
      }

      const response = await fetch(
        `http://127.0.0.1:8000/items/search?${params.toString()}`
      );

      if (!response.ok) {
        throw new Error("Unable to search the catalog.");
      }

      const data = await response.json();
      setItems(data);
    } catch (err) {
      setError(err.message || "Something went wrong.");
      setItems([]);
    } finally {
      setLoading(false);
    }
  }

  function renderItem(item) {
    return (
      <Link
        className="catalog-item"
        to={`/items/${item.id}`}
        key={item.id}
      >
        <div>
          <span className="catalog-item-category">
            {item.category}
          </span>
          <h3>{item.title}</h3>
          <span className="catalog-item-count">
            {item.rating_count}{" "}
            {item.rating_count === 1 ? "rating" : "ratings"}
          </span>
        </div>

        <strong className="catalog-item-score">
          {item.average_score !== null
            ? Number(item.average_score).toFixed(1)
            : "—"}
          <span>/10</span>
        </strong>
      </Link>
    );
  }

  return (
    <main className="catalog-page">
        <div className="catalog-breadcrumb">
            <Link to="/">Home</Link>
            <span>/</span>
            <span>Explore</span>
        </div>
      <header className="explore-heading">
        <p className="catalog-eyebrow">Discover</p>
        <h1>Explore</h1>
        <p>
          Find something to rate. See what the community thinks.
        </p>
      </header>

      <form className="catalog-search" onSubmit={searchItems}>
        <input
          type="text"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search movies, books, restaurants, and more..."
        />

        <select
          value={category}
          onChange={(event) => setCategory(event.target.value)}
        >
          {categories.map((name) => (
            <option key={name} value={name}>
              {name === "All" ? "All categories" : name}
            </option>
          ))}
        </select>

        <button type="submit" disabled={loading}>
          {loading ? "Searching..." : "Search"}
        </button>
      </form>

      {error && <p className="catalog-error">{error}</p>}

      {loading && (
        <div className="catalog-empty">Searching the catalog...</div>
      )}

      {!loading && hasSearched && !error && (
        <section className="catalog-results-section">
          <div className="catalog-section-heading">
            <h2>Search Results</h2>
            <span>{items.length}</span>
          </div>

          {items.length === 0 ? (
            <div className="catalog-empty">
              <h3>No matching items found</h3>
              <p>
                Try another search. If the item doesn't exist yet,
                you can add it when submitting a rating.
              </p>
            </div>
          ) : (
            <div className="catalog-results">
              {items.map(renderItem)}
            </div>
          )}
        </section>
      )}

      <section className="catalog-popular-section">
        <div className="catalog-section-heading">
          <h2>Popular in the Community</h2>
          <span>{popularItems.length}</span>
        </div>

        {popularLoading ? (
          <p className="catalog-helper">Loading popular items...</p>
        ) : popularError ? (
          <p className="catalog-error">{popularError}</p>
        ) : popularItems.length === 0 ? (
          <div className="catalog-empty">
            <h3>Nothing popular just yet</h3>
            <p>As people add ratings, popular items will appear here.</p>
          </div>
        ) : (
          <div className="catalog-results">
            {popularItems.map(renderItem)}
          </div>
        )}
      </section>

      {!hasSearched && (
        <div className="catalog-empty">
          <h3>Looking for something specific?</h3>
          <p>Use the search above to find an item in the catalog.</p>
        </div>
      )}
    </main>
  );
}

export default Explore;
