
import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";

const categories = [
  "Movie",
  "Book",
  "Restaurant",
  "Food & Drink",
  "Music",
  "Video Game",
  "Product",
  "Other",
];

function AddRating() {
  const { token } = useAuth();
  const navigate = useNavigate();

  const [itemName, setItemName] = useState("");
  const [category, setCategory] = useState("Movie");
  const [selectedItem, setSelectedItem] = useState(null);
  const [searchResults, setSearchResults] = useState([]);
  const [searching, setSearching] = useState(false);

  const [score, setScore] = useState("8.0");
  const [review, setReview] = useState("");

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  // Search the existing catalog as the user types.
  useEffect(() => {
    if (selectedItem || itemName.trim().length < 2) {
      setSearchResults([]);
      setSearching(false);
      return;
    }

    const controller = new AbortController();

    const timeout = setTimeout(async () => {
      setSearching(true);

      try {
        const params = new URLSearchParams({
          q: itemName.trim(),
          category,
          limit: "10",
        });

        const response = await fetch(
          `http://127.0.0.1:8000/items/search?${params}`,
          { signal: controller.signal }
        );

        if (!response.ok) {
          throw new Error("Catalog search failed.");
        }

        const data = await response.json();
        setSearchResults(data);
      } catch (err) {
        if (err.name !== "AbortError") {
          setSearchResults([]);
        }
      } finally {
        if (!controller.signal.aborted) {
          setSearching(false);
        }
      }
    }, 300);

    return () => {
      clearTimeout(timeout);
      controller.abort();
    };
  }, [itemName, category, selectedItem]);

  function handleItemChange(value) {
    setItemName(value);
    setSelectedItem(null);
    setError("");
    setSuccess("");
  }

  function selectItem(item) {
    setSelectedItem(item);
    setItemName(item.title);
    setCategory(item.category);
    setSearchResults([]);
  }

  function clearSelection() {
    setSelectedItem(null);
    setItemName("");
    setSearchResults([]);
  }

  async function handleSubmit(event) {
    event.preventDefault();

    setError("");
    setSuccess("");

    const title = selectedItem
      ? selectedItem.title
      : itemName.trim();

    const numericScore = Number(score);

    if (!title) {
      setError("Please enter an item name.");
      return;
    }

    if (!Number.isFinite(numericScore) || numericScore < 0 || numericScore > 10) {
      setError("Your score must be between 0 and 10.");
      return;
    }

    setSaving(true);

    try {
      const response = await fetch(
        "http://127.0.0.1:8000/ratings",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            item: title,
            category: selectedItem
              ? selectedItem.category
              : category,
            score: numericScore,
            review: review.trim() || null,
          }),
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data.detail || "Unable to submit your rating."
        );
      }

      setSuccess("Your rating was submitted successfully!");

      // Return to the activity feed after a successful submission.
      setTimeout(() => navigate("/"), 900);
    } catch (err) {
      setError(err.message || "Something went wrong.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className="catalog-page">
      <div className="catalog-breadcrumb">
        <Link to="/">Home</Link>
        <span>/</span>
        <span>Add Rating</span>
      </div>

      <header className="explore-heading">
        <p className="catalog-eyebrow">Your opinion matters</p>
        <h1>Add a Rating</h1>
        <p>Find something in the catalog or add something new.</p>
      </header>

      <form className="add-rating-form" onSubmit={handleSubmit}>
        <label htmlFor="rating-item">What are you rating?</label>

        <div className="rating-item-input">
          <input
            id="rating-item"
            type="text"
            value={itemName}
            onChange={(event) => handleItemChange(event.target.value)}
            placeholder="Search for a movie, book, restaurant..."
            autoComplete="off"
            required
          />

          {selectedItem && (
            <button
              type="button"
              className="clear-item-button"
              onClick={clearSelection}
            >
              Change
            </button>
          )}
        </div>

        {searching && (
          <p className="catalog-helper">Searching the catalog...</p>
        )}

        {!selectedItem && searchResults.length > 0 && (
          <div className="rating-search-results">
            {searchResults.map((item) => (
              <button
                type="button"
                key={item.id}
                className="rating-search-result"
                onClick={() => selectItem(item)}
              >
                <span>
                  <strong>{item.title}</strong>
                  <small>{item.category}</small>
                </span>

                <span className="rating-search-score">
                  {item.average_score !== null
                    ? Number(item.average_score).toFixed(1)
                    : "—"}
                  <small>{item.rating_count} ratings</small>
                </span>
              </button>
            ))}
          </div>
        )}

        {!selectedItem &&
          itemName.trim().length >= 2 &&
          !searching &&
          searchResults.length === 0 && (
            <p className="catalog-helper">
              No matching items found. You can create a new catalog item
              by submitting your rating.
            </p>
          )}

        {selectedItem && (
          <p className="selected-item-message">
            Selected existing item: {selectedItem.title}
          </p>
        )}

        {!selectedItem && (
          <>
            <label htmlFor="rating-category">Category</label>
            <select
              id="rating-category"
              value={category}
              onChange={(event) => setCategory(event.target.value)}
            >
              {categories.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </>
        )}

        <label htmlFor="rating-score">Your score (0–10)</label>
        <input
          id="rating-score"
          type="number"
          min="0"
          max="10"
          step="0.1"
          value={score}
          onChange={(event) => setScore(event.target.value)}
          required
        />

        <label htmlFor="rating-review">Written review (optional)</label>
        <textarea
          id="rating-review"
          rows="5"
          value={review}
          onChange={(event) => setReview(event.target.value)}
          placeholder="What did you think?"
        />

        {error && <p className="catalog-error">{error}</p>}
        {success && <p className="catalog-success">{success}</p>}

        <button type="submit" disabled={saving}>
          {saving ? "Submitting..." : "Submit Rating"}
        </button>
      </form>
    </main>
  );
}

export default AddRating;
