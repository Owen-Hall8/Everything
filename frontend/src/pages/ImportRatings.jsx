
import { useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import "./ImportRatings.css";

const API_URL = "http://127.0.0.1:8000";

function ImportRatings() {
  const { token } = useAuth();

  const [platform, setPlatform] = useState("letterboxd");
  const [files, setFiles] = useState([]);
  const [preview, setPreview] = useState(null);
  const [selectedRows, setSelectedRows] = useState([]);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [loadingCommit, setLoadingCommit] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(null);

  async function readResponse(response) {
    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.detail || "Something went wrong.");
    }

    return data;
  }

  function handleFileChange(event) {
    const selectedFiles = Array.from(event.target.files || []);

    setFiles(selectedFiles);
    setPreview(null);
    setSelectedRows([]);
    setSuccess(null);
    setError("");
  }

  function handlePlatformChange(event) {
    setPlatform(event.target.value);
    setPreview(null);
    setSelectedRows([]);
    setSuccess(null);
    setError("");
  }

  async function handlePreview(event) {
    event.preventDefault();

    if (!token) {
      setError("Your session has expired. Please log in again.");
      return;
    }

    if (files.length === 0) {
        setError("Please choose at least one CSV file.");
        return;
    }

    if (
        files.some((selectedFile) =>
            !selectedFile.name.toLowerCase().endsWith(".csv")
        )
    ) {
        setError("Please select CSV files only.");
        return;
    }

    if (platform === "goodreads" && files.length !== 1) {
        setError("Please select exactly one Goodreads CSV file.");
        return;
    }

    setLoadingPreview(true);
    setError("");
    setPreview(null);
    setSelectedRows([]);
    setSuccess(null);

    try {
      const formData = new FormData();

    files.forEach((selectedFile) => {
        formData.append("files", selectedFile);
        });

      const response = await fetch(
        `${API_URL}/imports/preview?platform=${encodeURIComponent(platform)}`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
          },
          body: formData,
        }
      );

      const data = await readResponse(response);

      setPreview(data);

      // Automatically select only rows that are safe to import.
      const readyIndices = data.rows
        .map((row, index) => row.status === "ready" ? index : null)
        .filter((index) => index !== null);

      setSelectedRows(readyIndices);
    } catch (err) {
      setError(err.message || "Could not preview this file.");
    } finally {
      setLoadingPreview(false);
    }
  }

  function toggleRow(index) {
    setSelectedRows((previous) =>
      previous.includes(index)
        ? previous.filter((selected) => selected !== index)
        : [...previous, index]
    );
  }

  function selectAllReady() {
    if (!preview) return;

    const readyIndices = preview.rows
      .map((row, index) => row.status === "ready" ? index : null)
      .filter((index) => index !== null);

    setSelectedRows(readyIndices);
  }

  function deselectAll() {
    setSelectedRows([]);
  }

  async function handleCommit() {
    if (!preview || selectedRows.length === 0) {
      setError("Select at least one eligible rating to import.");
      return;
    }

    const confirmed = window.confirm(
      `Import ${selectedRows.length} rating(s) from ${
        platform === "letterboxd" ? "Letterboxd" : "Goodreads"
      }? Existing ratings will not be overwritten.`
    );

    if (!confirmed) return;

    setLoadingCommit(true);
    setError("");
    setSuccess(null);

    try {
      // Send only the selected fields expected by the backend.
      const rows = selectedRows.map((index) => {
        const row = preview.rows[index];

        return {
          item: row.item,
          category: row.category,
          score: row.score,
          review: row.review || null,
        };
      });

      const response = await fetch(`${API_URL}/imports/commit`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          platform,
          rows,
        }),
      });

      const data = await readResponse(response);

      setSuccess(data);

      // Remove imported candidates from the current preview.
      setPreview((previous) => ({
        ...previous,
        rows: previous.rows.map((row, index) =>
          selectedRows.includes(index)
            ? { ...row, status: "imported" }
            : row
        ),
        ready_count: Math.max(
          0,
          previous.ready_count - selectedRows.length
        ),
      }));

      setSelectedRows([]);
    } catch (err) {
      setError(err.message || "The import could not be completed.");
    } finally {
      setLoadingCommit(false);
    }
  }

  function getStatusLabel(status) {
    switch (status) {
      case "ready":
        return "Ready to import";
      case "already_rated":
        return "Already rated";
      case "duplicate_in_file":
        return "Duplicate in file";
      case "imported":
        return "Imported";
      default:
        return status;
    }
  }

  return (
    <main className="import-page">
      <div className="import-container">
        <Link to="/" className="import-back-link">
          ← Back to Home
        </Link>

        <header className="import-header">
          <span className="import-eyebrow">BRING YOUR RATINGS TOGETHER</span>
          <h1>Import Ratings</h1>
          <p>
            Bring your existing ratings into EVERYTHING. and keep all
            the things you love in one place.
          </p>
        </header>

        <section className="import-panel">
          <div className="import-panel-heading">
            <span className="import-step">01</span>
            <div>
              <h2>Choose your platform</h2>
              <p>Select where your ratings are coming from.</p>
            </div>
          </div>

          <form onSubmit={handlePreview}>
            <label className="import-field-label" htmlFor="import-platform">
              Platform
            </label>

            <select
              id="import-platform"
              className="import-select"
              value={platform}
              onChange={handlePlatformChange}
              disabled={loadingPreview || loadingCommit}
            >
              <option value="letterboxd">Letterboxd</option>
              <option value="goodreads">Goodreads</option>
            </select>

            <div className="import-platform-help">
              {platform === "letterboxd" ? (
                <>
                  <strong>Letterboxd</strong>
                  <p>
                    Export your Letterboxd data, extract the ZIP, and select
                    both ratings.csv and reviews.csv together. We'll combine
                    matching films and preserve your written reviews.
                    </p>
                </>
              ) : (
                <>
                  <strong>Goodreads</strong>
                  <p>
                    Export your Goodreads library and select the
                    resulting CSV file.
                  </p>
                </>
              )}
            </div>

            <label className="import-field-label" htmlFor="import-file">
                {platform === "letterboxd" ? "CSV files" : "CSV file"}
            </label>

            <input
                key={platform}
                id="import-file"
                className="import-file-input"
                type="file"
                accept=".csv,text/csv"
                multiple={platform === "letterboxd"}
                onChange={handleFileChange}
                disabled={loadingPreview || loadingCommit}
            />

            {files.length > 0 && (
            <div className="import-file-name">
                <strong>Selected files:</strong>
                <ul>
                {files.map((selectedFile) => (
                    <li key={`${selectedFile.name}-${selectedFile.size}`}>
                    {selectedFile.name}
                    </li>
                ))}
                </ul>
            </div>
            )}

            <button
              type="submit"
              className="import-primary-button"
              disabled={files.length === 0 || loadingPreview || loadingCommit}
            >
              {loadingPreview ? "Analyzing CSV..." : "Preview Import →"}
            </button>
          </form>
        </section>

        {error && (
          <div className="import-alert import-alert-error" role="alert">
            {error}
          </div>
        )}

        {success && (
          <div className="import-alert import-alert-success" role="status">
            <h3>Import completed!</h3>
            <p>
              Successfully imported <strong>{success.imported_count}</strong>{" "}
              rating(s).
            </p>
            <p>
              Skipped: <strong>{success.skipped_count}</strong>
            </p>
          </div>
        )}

        {preview && (
          <section className="import-preview">
            <div className="import-panel-heading">
              <span className="import-step">02</span>
              <div>
                <h2>Review your ratings</h2>
                <p>
                  Check the results before adding anything to your account.
                </p>
              </div>
            </div>

            <div className="import-stats">
              <div className="import-stat">
                <strong>{preview.total_rows}</strong>
                <span>Rated items</span>
              </div>

              <div className="import-stat">
                <strong>{preview.ready_count}</strong>
                <span>Ready</span>
              </div>

              <div className="import-stat">
                <strong>{preview.already_rated_count}</strong>
                <span>Already rated</span>
              </div>

              <div className="import-stat">
                <strong>{preview.duplicate_in_file_count}</strong>
                <span>Duplicates</span>
              </div>

              <div className="import-stat">
                <strong>{preview.skipped_count}</strong>
                <span>Skipped rows</span>
              </div>
            </div>

            <div className="import-conversion-note">
              <strong>Rating conversion:</strong>{" "}
              {platform === "letterboxd" ? "Letterboxd" : "Goodreads"} ratings
              are converted from a 5-point scale to EVERYTHING.'s 10-point
              scale. For example, 4.25 becomes 8.5.
            </div>

            <div className="import-selection-heading">
              <div>
                <h3>Import selection</h3>
                <p>
                  {selectedRows.length} of {preview.ready_count} eligible
                  rating(s) selected.
                </p>
              </div>

              <div className="import-selection-actions">
                <button type="button" onClick={selectAllReady}>
                  Select all
                </button>
                <button type="button" onClick={deselectAll}>
                  Clear
                </button>
              </div>
            </div>

            {preview.rows.length === 0 ? (
              <div className="import-empty">
                No rated items were found in this file.
              </div>
            ) : (
              <div className="import-table-wrapper">
                <table className="import-table">
                  <thead>
                    <tr>
                      <th>Select</th>
                      <th>Item</th>
                      <th>Category</th>
                      <th>Score</th>
                      <th>Status</th>
                    </tr>
                  </thead>

                  <tbody>
                    {preview.rows.map((row, index) => (
                      <tr key={`${row.row_number}-${index}`}>
                        <td>
                          {row.status === "ready" ? (
                            <input
                              type="checkbox"
                              checked={selectedRows.includes(index)}
                              onChange={() => toggleRow(index)}
                              aria-label={`Select ${row.item}`}
                            />
                          ) : (
                            <span className="import-no-selection">—</span>
                          )}
                        </td>

                        <td>
                          <strong>{row.item}</strong>
                          {row.review && (
                            <p className="import-review-preview">
                              {row.review}
                            </p>
                          )}
                          <span className="import-row-number">
                            {row.source_file
                                ? `${row.source_file} · row ${row.row_number}`
                                : `CSV row ${row.row_number}`}
                        </span>
                        </td>

                        <td>{row.category}</td>

                        <td>
                          <strong className="import-score">
                            {Number(row.score).toFixed(2).replace(/\.?0+$/, "")}
                          </strong>
                          <span className="import-score-denominator">/10</span>
                        </td>

                        <td>
                          <span
                            className={`import-status import-status-${row.status}`}
                          >
                            {getStatusLabel(row.status)}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {preview.skipped_rows?.length > 0 && (
              <details className="import-skipped-details">
                <summary>
                  View {preview.skipped_rows.length} skipped CSV row(s)
                </summary>

                <li key={`${row.source_file || "csv"}-${row.row_number}`}>
                    <strong>
                        {row.source_file
                        ? `${row.source_file}, row ${row.row_number}:`
                        : `Row ${row.row_number}:`}
                    </strong>{" "}
                    {row.reason}
                    </li>
              </details>
            )}

            <div className="import-commit-section">
              <div>
                <h3>Ready to bring them over?</h3>
                <p>
                  Only selected ratings marked Ready to import will be
                  submitted. Existing ratings will not be overwritten.
                </p>
              </div>

              <button
                type="button"
                className="import-primary-button"
                onClick={handleCommit}
                disabled={selectedRows.length === 0 || loadingCommit}
              >
                {loadingCommit
                  ? "Importing..."
                  : `Import ${selectedRows.length} Selected Rating(s)`}
              </button>
            </div>
          </section>
        )}
      </div>
    </main>
  );
}

export default ImportRatings;
