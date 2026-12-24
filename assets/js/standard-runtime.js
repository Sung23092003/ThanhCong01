/* Standard template runtime (RSVP/Wishes) — tách từ standard-refactored.html để không bị
   các bước dọn dẹp HTML dạng chuỗi khi lưu mẫu/publish vô tình loại bỏ.
   File này được mẫu nạp qua thẻ script ngoài trỏ tới /assets/js/standard-runtime.js. */
(function () {
      "use strict";

      const INVITATION_ENDPOINT =
        "https://api.nhathieponline.com/api/v1/wedding/invitation";
      const RSVP_ENDPOINT = "https://api.nhathieponline.com/api/v1/wedding/rsvp";
      const WISH_ENDPOINT = "https://api.nhathieponline.com/api/v1/wedding/wishes";
      const RUNTIME_KEY = "__standardRefactoredRuntimeMounted";

      const state = {
        currentRsvpTab: "attending",
        cachedRsvps: Array.isArray(window.__preloadedRsvps)
          ? window.__preloadedRsvps.slice()
          : [],
        cachedWishes: Array.isArray(window.__preloadedWishes)
          ? window.__preloadedWishes.slice()
          : [],
        loading: {
          fetchingInvitation: false,
          submittingRsvp: false,
          submittingWish: false,
        },
        pendingUnlockPromise: null,
      };

      function firstDefined(...values) {
        for (const value of values) {
          if (value !== undefined && value !== null) {
            return value;
          }
        }
        return undefined;
      }

      function toTrimmedString(value) {
        if (value === undefined || value === null) {
          return "";
        }
        return String(value).trim();
      }

      function firstNonEmpty(...values) {
        for (const value of values) {
          const normalized = toTrimmedString(value);
          if (normalized) {
            return normalized;
          }
        }
        return "";
      }

      function normalizeLockFlag(value) {
        if (typeof value === "string") {
          const normalized = value.trim().toLowerCase();
          return normalized === "true" || normalized === "1";
        }
        return value === true || value === 1;
      }

      function normalizeStatus(value) {
        const normalized = toTrimmedString(value).toLowerCase();
        if (
          normalized === "declined" ||
          normalized === "no" ||
          normalized === "false" ||
          normalized === "not_attending" ||
          normalized.indexOf("khong") !== -1
        ) {
          return "declined";
        }
        return "attending";
      }

      function escapeHtml(text) {
        if (!text) return "";
        const div = document.createElement("div");
        div.textContent = text;
        return div.innerHTML;
      }

      function notify(message) {
        if (typeof window.showToast === "function") {
          window.showToast(message);
          return;
        }
        window.alert(message);
      }

      function formatDateTime(value) {
        if (!value) return "";
        try {
          return new Date(value).toLocaleDateString("vi-VN", {
            day: "2-digit",
            month: "2-digit",
            year: "numeric",
            hour: "2-digit",
            minute: "2-digit",
          });
        } catch (_error) {
          return String(value);
        }
      }

      function resolveApiPayload(responseData) {
        const levelOne = responseData?.data ?? responseData ?? {};
        const nestedData = levelOne?.data;

        if (
          nestedData &&
          typeof nestedData === "object" &&
          !Array.isArray(nestedData) &&
          (nestedData.invitation ||
            Array.isArray(nestedData.wishes) ||
            Array.isArray(nestedData.rsvps) ||
            nestedData.stats)
        ) {
          const payload = { ...nestedData };
          if (!Array.isArray(payload.wishes) && Array.isArray(levelOne?.wishes)) {
            payload.wishes = levelOne.wishes;
          }
          if (!Array.isArray(payload.rsvps) && Array.isArray(levelOne?.rsvps)) {
            payload.rsvps = levelOne.rsvps;
          }
          if (!Array.isArray(payload.wishes) && Array.isArray(responseData?.wishes)) {
            payload.wishes = responseData.wishes;
          }
          if (!Array.isArray(payload.rsvps) && Array.isArray(responseData?.rsvps)) {
            payload.rsvps = responseData.rsvps;
          }
          return payload;
        }

        if (levelOne && typeof levelOne === "object" && !Array.isArray(levelOne)) {
          const payload = { ...levelOne };
          if (!Array.isArray(payload.wishes) && Array.isArray(responseData?.wishes)) {
            payload.wishes = responseData.wishes;
          }
          if (!Array.isArray(payload.rsvps) && Array.isArray(responseData?.rsvps)) {
            payload.rsvps = responseData.rsvps;
          }
          return payload;
        }

        return levelOne;
      }

      function resolveSlugFromHost() {
        const host = (window.location.hostname || "").toLowerCase();
        if (!host) return "";

        const parts = host.split(".").filter(Boolean);
        if (host.includes("localhost") || host.includes("127.0.0.1")) {
          return parts.length >= 2 ? parts[0] : "";
        }

        return parts.length >= 3 ? parts[0] : "";
      }

      function resolveSlugFromLocation() {
        try {
          const query = new URLSearchParams(window.location.search || "");
          const querySlug = firstNonEmpty(
            query.get("slug"),
            query.get("invitationSlug"),
            query.get("invitation_slug"),
          );
          if (querySlug) {
            return querySlug;
          }

          const hash = window.location.hash || "";
          if (hash) {
            const hashString = hash.replace(/^#\/?/, "");
            if (hashString) {
              const hashParams = new URLSearchParams(hashString);
              const hashSlug = firstNonEmpty(
                hashParams.get("slug"),
                hashParams.get("invitationSlug"),
                hashParams.get("invitation_slug"),
              );
              if (hashSlug) {
                return hashSlug;
              }

              const hashPath = hashString.split("/").filter(Boolean);
              if (hashPath.length > 0) {
                const lastHashSegment = hashPath[hashPath.length - 1];
                if (lastHashSegment && /^[a-zA-Z0-9_-]+$/.test(lastHashSegment)) {
                  return decodeURIComponent(lastHashSegment);
                }
              }

              if (/^[a-zA-Z0-9_-]+$/.test(hashString)) {
                return decodeURIComponent(hashString);
              }
            }
          }

          // Lấy từ hostname (subdomain) - ví dụ: loving-sunflower-wedding-177717053420N.thieponline.net
          const hostname = window.location.hostname || "";
          if (hostname) {
            const parts = hostname.split('.');
            if (parts.length > 2) {
              const subdomain = parts[0]; // loving-sunflower-wedding-177717053420N
              if (subdomain && /^[a-zA-Z0-9_-]+$/.test(subdomain)) {
                return subdomain;
              }
            }
          }

          const pathname = window.location.pathname || "";
          const patterns = [
            /\/invitation\/([^/?#]+)/i,
            /\/wedding\/([^/?#]+)/i,
            /\/thiep-cuoi\/([^/?#]+)/i,
          ];
          for (const pattern of patterns) {
            const match = pathname.match(pattern);
            if (match && match[1]) {
              return decodeURIComponent(match[1]);
            }
          }

          const compactPath = pathname.replace(/^\/+|\/+$/g, "");
          // Pathname "blank"/"srcdoc" là của iframe document.write, không phải slug thiệp.
          const isBogusPathSlug =
            compactPath === "blank" || compactPath === "srcdoc";
          /* Cho phép dấu "-" (chuẩn UUID) và dấu "_" thay vì loại trừ chúng */
          if (
            compactPath &&
            !isBogusPathSlug &&
            compactPath.indexOf("/") === -1 &&
            compactPath.indexOf(".") === -1 &&
            /^[a-zA-Z0-9_-]+$/.test(compactPath)
          ) {
            return decodeURIComponent(compactPath);
          }

          /* Fallback an toàn: lấy đoạn cuối của URL nếu cấu trúc domain/uuid */
          if (compactPath && !isBogusPathSlug) {
            const segments = compactPath.split("/").filter(Boolean);
            if (segments.length >= 1) {
              const lastSegment = segments[0];
              if (
                lastSegment &&
                lastSegment !== "blank" &&
                lastSegment !== "srcdoc" &&
                /^[a-zA-Z0-9_-]+$/.test(lastSegment) &&
                !lastSegment.includes(".")
              ) {
                return decodeURIComponent(lastSegment);
              }
            }
          }

          return "";
        } catch (_error) {
          return "";
        }
      }

      function resolvePageSlug() {
        // Giá trị host cấp (invitation_slug/lock status) phải thắng location:
        // trong iframe document.write, pathname là "blank" khiến location fallback
        // trả slug rác trước khi kịp đọc giá trị đúng (giống getSlug của mẫu 2/3).
        return firstNonEmpty(
          resolveSlugFromDom(),
          window.invitation_slug,
          window.__invitationSlug,
          window.__INVITATION_SLUG__,
          window.invitationLockStatus?.slug,
          window.__invitationData?.slug,
          window.__invitation?.slug,
          resolveSlugFromLocation(),
          resolveSlugFromHost(),
        );
      }

      function resolveSlugFromDom() {
        try {
          return firstNonEmpty(
            document.body?.getAttribute("data-invitation-slug"),
            document.documentElement?.getAttribute("data-invitation-slug"),
            document
              .querySelector("[data-invitation-slug]")
              ?.getAttribute("data-invitation-slug"),
            document
              .querySelector('meta[name="invitation-slug"]')
              ?.getAttribute("content"),
            window.__invitationSlug,
            window.__INVITATION_SLUG__,
            window.__invitationData?.slug,
            window.__invitation?.slug,
          );
        } catch (_error) {
          return "";
        }
      }

      function resolveUuidFromLocation() {
        try {
          // Chỉ lấy UUID từ query params (nếu có)
          // KHÔNG extract từ hostname/pathname vì đó là slug, không phải UUID
          const query = new URLSearchParams(window.location.search || "");
          const queryUuid = firstNonEmpty(
            query.get("uuid"),
            query.get("invitation_uuid"),
            query.get("invitationUuid"),
          );
          if (queryUuid) {
            console.log('[resolveUuidFromLocation] Found in query:', queryUuid);
            return queryUuid;
          }

          console.log('[resolveUuidFromLocation] No UUID in query params');
          return "";
        } catch (_error) {
          console.error('[resolveUuidFromLocation] error:', _error);
          return "";
        }
      }

      function resolveUuidFromDom() {
        try {
          return firstNonEmpty(
            document.body?.getAttribute("data-invitation-uuid"),
            document.documentElement?.getAttribute("data-invitation-uuid"),
            document
              .querySelector("[data-invitation-uuid]")
              ?.getAttribute("data-invitation-uuid"),
            document
              .querySelector('meta[name="invitation-uuid"]')
              ?.getAttribute("content"),
            window.__invitationUuid,
            window.__INVITATION_UUID__,
            window.__invitationData?.uuid,
            window.__invitation?.uuid,
          );
        } catch (_error) {
          return "";
        }
      }

      function getInvitationContext() {
        const lockStatus = window.invitationLockStatus || {};

        return {
          uuid: firstNonEmpty(
            lockStatus.uuid,
            lockStatus.invitation_uuid,
            window.invitation_uuid,
            resolveUuidFromDom(),
            // KHÔNG gọi resolveUuidFromLocation() vì URL không chứa UUID thực
          ),
          slug: firstNonEmpty(
            lockStatus.slug,
            lockStatus.invitation_slug,
            window.invitation_slug,
            resolveSlugFromDom(),
            resolveSlugFromLocation(),
            resolveSlugFromHost(),
          ),
        };
      }

      function syncGlobalLockStatus(partial = {}) {
        const previous = window.invitationLockStatus || {};
        const next = {
          ...previous,
          ...partial,
        };

        if (partial.wishesLocked !== undefined) {
          next.wishesLocked = normalizeLockFlag(partial.wishesLocked);
        }

        if (partial.rsvpLocked !== undefined) {
          next.rsvpLocked = normalizeLockFlag(partial.rsvpLocked);
        }

        window.invitationLockStatus = next;
        window.lockStatus = next;

        if (next.uuid) {
          window.invitation_uuid = next.uuid;
        }

        if (next.slug) {
          window.invitation_slug = next.slug;
        }

        return next;
      }

      function getStorageKey(type) {
        const context = getInvitationContext();
        const slug = context.slug || "unknown";
        return `invitation_${slug}_${type}`;
      }

      function getWishesForm() {
        return (
          document.querySelector('[data-edit-wishes="form"]') ||
          document.querySelector("[data-edit-wishes-form]") ||
          document.getElementById("wishForm") ||
          document.getElementById("wishesForm")
        );
      }

      function getRsvpForm() {
        return (
          document.querySelector('[data-edit-rsvp="form"]') ||
          document.querySelector("[data-edit-rsvp-form]") ||
          document.getElementById("rsvpForm")
        );
      }

      function ensureSubmitButtonIds() {
        const wishesForm = getWishesForm();
        const rsvpForm = getRsvpForm();

        const wishesSubmit = wishesForm?.querySelector(
          'button[type="submit"], input[type="submit"]',
        );
        if (wishesSubmit) {
          wishesSubmit.id = "btn_submit_wish";
        }

        const rsvpSubmit = rsvpForm?.querySelector(
          'button[type="submit"], input[type="submit"]',
        );
        if (rsvpSubmit) {
          rsvpSubmit.id = "btn_submit_rsvp";
        }
      }

      function hasSeparateWishForm(rsvpForm) {
        const wishesForm = getWishesForm();
        return !!(wishesForm && wishesForm !== rsvpForm);
      }

      function shouldSubmitBoth(rsvpForm) {
        if (!rsvpForm || !rsvpForm.getAttribute) return false;
        const submitBoth =
          toTrimmedString(
            rsvpForm.getAttribute("data-submit-both"),
          ).toLowerCase() === "true";
        return submitBoth && !hasSeparateWishForm(rsvpForm);
      }

      function toggleEyeButton(hasData) {
        const eyeBtn = document.querySelector(".rsvp-eye-btn");
        if (!eyeBtn) return;

        if (hasData) {
          eyeBtn.style.display = "flex";
          eyeBtn.classList.add("bounce");
        } else {
          eyeBtn.style.display = "none";
          eyeBtn.classList.remove("bounce");
        }
      }

      function updateRsvpCounts() {
        const attending = state.cachedRsvps.filter(
          (item) => normalizeStatus(item?.status) === "attending",
        ).length;
        const declined = state.cachedRsvps.filter(
          (item) => normalizeStatus(item?.status) === "declined",
        ).length;

        document
          .querySelectorAll(".attending-count")
          .forEach((el) => (el.textContent = String(attending)));
        document
          .querySelectorAll(".declined-count")
          .forEach((el) => (el.textContent = String(declined)));
      }

      function renderRsvpList(status) {
        const listEl = document.getElementById("rsvpList");
        if (!listEl) return;

        const normalizedStatus =
          status === "declined" ? "declined" : "attending";
        const filtered = state.cachedRsvps.filter(
          (item) => normalizeStatus(item?.status) === normalizedStatus,
        );

        const isDeclined = normalizedStatus === "declined";
        let markup;

        if (filtered.length === 0) {
          const emptyMsg = isDeclined
            ? "Chưa có khách từ chối tham dự"
            : "Chưa có khách xác nhận tham dự";
          markup = `<div class="rsvp-empty">${emptyMsg}</div>`;
        } else {
          const eventLabels = {
            an_hoi: "Lễ Ăn Hỏi",
            cuoi_nha_trai: "Tiệc Cưới Nhà Trai",
            cuoi_nha_gai: "Tiệc Cưới Nhà Gái",
          };

          let html = "";
          filtered.forEach((rsvp) => {
            const events = Array.isArray(rsvp?.event_types)
              ? rsvp.event_types
                .map((eventKey) => eventLabels[eventKey] || eventKey)
                .join(", ")
              : "";

            html += `
              <div class="rsvp-item">
                  <div class="rsvp-avatar${isDeclined ? " rsvp-avatar--declined" : ""}">${isDeclined ? "✗" : "✓"}</div>
                  <div class="rsvp-item-content">
                      <div class="rsvp-item-name">${escapeHtml(rsvp?.guest_name || "Khách")}</div>
                      ${events ? `<div class="rsvp-item-events">${escapeHtml(events)}</div>` : ""}
                      ${rsvp?.number_of_guests ? `<div class="rsvp-item-guests">Số khách: ${rsvp.number_of_guests}</div>` : ""}
                      ${rsvp?.message ? `<div class="rsvp-item-message">"${escapeHtml(rsvp.message)}"</div>` : ""}
                      ${rsvp?.created_at ? `<div class="rsvp-item-date">${formatDateTime(rsvp.created_at)}</div>` : ""}
                  </div>
              </div>
            `;
          });
          markup = html;
        }

        listEl.innerHTML = markup;
        const inlineListEl = document.getElementById("rsvpInlineList");
        if (inlineListEl) inlineListEl.innerHTML = markup;
      }

      function renderWishes(wishes) {
        const container = document.getElementById("wishList");
        if (!container) return;

        if (!Array.isArray(wishes) || wishes.length === 0) {
          container.innerHTML =
            '<p class="wish-empty">Chưa có lời chúc nào. Hãy là người đầu tiên!</p>';
          return;
        }

        let html = "";

        wishes.forEach((wish) => {
          html += `
              <div class="wish-item">
                  <div class="wish-avatar">♥</div>
                  <div class="wish-content">
                      <span class="wish-name">${escapeHtml(wish?.guest_name || wish?.name || "Khách")}</span>
                      <p class="wish-text">"${escapeHtml(wish?.message || "")}"</p>
                      <small class="wish-item-date">${formatDateTime(wish?.created_at || wish?.date)}</small>
                  </div>
              </div>
            `;
        });

        container.innerHTML = html;
      }

      function fetchAndRenderWishes() {
        renderWishes(state.cachedWishes);
      }

      function collectEvents(form, formData) {
        const events = [];

        formData.getAll("event").forEach((value) => {
          if (value && !events.includes(value)) {
            events.push(value);
          }
        });

        if (events.length === 0) {
          form
            .querySelectorAll('input[name="event"]:checked')
            .forEach((element) => {
              if (element.value && !events.includes(element.value)) {
                events.push(element.value);
              }
            });
        }

        if (events.length === 0) {
          const possibleEventNames = [
            "an_hoi",
            "anhoi",
            "cuoi_nha_trai",
            "nha_trai",
            "cuoi_nha_gai",
            "nha_gai",
            "an_cuoi",
            "le_cuoi",
            "vu_quy",
            "thanh_hon",
          ];

          possibleEventNames.forEach((eventName) => {
            const checkbox = form.querySelector(
              `input[name*="${eventName}"]:checked`,
            );
            if (checkbox) {
              const normalizedValue = checkbox.value || eventName;
              if (!events.includes(normalizedValue)) {
                events.push(normalizedValue);
              }
            }
          });
        }

        if (events.length === 0) {
          form
            .querySelectorAll(
              ".event-item.active, .event-item.selected, [data-event].active, [data-event].selected",
            )
            .forEach((element) => {
              const value =
                element.getAttribute("data-event") ||
                element.getAttribute("data-value") ||
                (element.innerText || "").trim();

              if (!value) return;

              const normalizedValue = value
                .toLowerCase()
                .replace(/\s+/g, "_");
              if (!events.includes(normalizedValue)) {
                events.push(normalizedValue);
              }
            });
        }

        return events;
      }

      function resolveStatus(form, formData) {
        const directStatus =
          formData.get("status") ||
          formData.get("attendance") ||
          formData.get("attending") ||
          formData.get("participation") ||
          "";

        if (directStatus) {
          return normalizeStatus(directStatus);
        }

        const checkedInput =
          form.querySelector('[data-edit-rsvp="status"]:checked') ||
          form.querySelector('input[name="attendance"]:checked');

        if (checkedInput) {
          return normalizeStatus(
            checkedInput.getAttribute("data-rsvp-value") ||
            checkedInput.value,
          );
        }

        return "attending";
      }

      function resolveGuests(form, formData) {
        const guestCountElement =
          form.querySelector("#guestCount") ||
          document.getElementById("guestCount");
        const fromElement =
          guestCountElement && guestCountElement.value !== undefined
            ? guestCountElement.value
            : guestCountElement?.textContent;
        const raw = firstNonEmpty(
          fromElement,
          formData.get("number_of_guests"),
          "1",
        );
        const parsed = parseInt(raw, 10);
        if (Number.isNaN(parsed)) return 1;
        return parsed;
      }

      function resetRsvpForm(form) {
        if (!form) return;
        form.reset();

        const guestCountElement =
          form.querySelector("#guestCount") ||
          document.getElementById("guestCount");
        if (guestCountElement) {
          guestCountElement.textContent = "1";
        }
      }

      function getInvitationUuid() {
        try {
          // Lấy từ window object (truyền từ editor hoặc đã được sync từ API)
          if (window.invitation_uuid) {
            // Kiểm tra xem có phải UUID chuẩn không (có dấu gạch ngang)
            // UUID chuẩn: e19b3e7a-3f87-11f1-bcb3-c2b95d5c6d4a
            // UUID sai: 1777170534200 (chỉ là số)
            if (window.invitation_uuid.includes('-')) {
              return window.invitation_uuid;
            }
          }

          // Lấy từ invitationLockStatus (đã được sync từ API)
          if (window.invitationLockStatus?.uuid) {
            if (window.invitationLockStatus.uuid.includes('-')) {
              return window.invitationLockStatus.uuid;
            }
          }

          // Lấy từ sessionStorage (nếu có và là UUID chuẩn)
          if (typeof sessionStorage !== 'undefined') {
            const stored = sessionStorage.getItem('invitation_uuid');
            if (stored && stored.includes('-')) {
              return stored;
            }
          }

          // Lấy từ DOM
          const domUuid = resolveUuidFromDom();
          if (domUuid && domUuid.includes('-')) {
            return domUuid;
          }

          // KHÔNG lấy từ URL vì URL chỉ chứa slug, không chứa UUID thực
          // UUID thực phải được lấy từ API
        } catch (e) {
          console.warn('Failed to get invitation_uuid:', e);
        }
        return '';
      }

      function attachInvitationRef(payload, context) {
        const nextPayload = { ...(payload || {}) };

        // Debug logging
        console.log('[attachInvitationRef] context:', context);
        console.log('[attachInvitationRef] payload before:', payload);

        if (context?.uuid) {
          nextPayload.invitation_uuid = context.uuid;
        }
        // Thêm uuid từ sessionStorage nếu chưa có
        if (!nextPayload.invitation_uuid) {
          const uuid = getInvitationUuid();
          console.log('[attachInvitationRef] getInvitationUuid():', uuid);
          if (uuid) {
            nextPayload.invitation_uuid = uuid;
          }
        }
        if (context?.slug) {
          nextPayload.slug = context.slug;
        }

        console.log('[attachInvitationRef] payload after:', nextPayload);
        return nextPayload;
      }

      function setButtonLoading(button, isLoading, loadingText) {
        if (!button) return;

        if (isLoading) {
          button.disabled = true;
          button.dataset.oldText = button.textContent || "";
          button.textContent = loadingText;
          return;
        }

        button.disabled = false;
        if (button.dataset.oldText) {
          button.textContent = button.dataset.oldText;
        }
      }

      window.openRsvpModal = function () {
        const modal = document.getElementById("rsvpModal");
        if (!modal) return;
        modal.classList.add("active");
        document.body.style.overflow = "hidden";
        window.switchRsvpTab(state.currentRsvpTab);
      };

      window.closeRsvpModal = function () {
        const modal = document.getElementById("rsvpModal");
        if (!modal) return;
        modal.classList.remove("active");
        document.body.style.overflow = "";
      };

      window.switchRsvpTab = function (tab, btn) {
        state.currentRsvpTab = tab === "declined" ? "declined" : "attending";

        // Đồng bộ trạng thái active cho cả tab trong modal lẫn tab inline trong section.
        document.querySelectorAll(".rsvp-tab").forEach((element) => {
          const isDeclinedTab = element.classList.contains("declined");
          element.classList.toggle(
            "active",
            isDeclinedTab === (state.currentRsvpTab === "declined"),
          );
        });

        renderRsvpList(state.currentRsvpTab);
      };

      window.changeGuests = function (delta) {
        const countElement = document.getElementById("guestCount");
        if (!countElement) return;

        const current = parseInt(countElement.textContent || "1", 10);
        const next = Math.max(
          1,
          Math.min(100, (Number.isNaN(current) ? 1 : current) + delta),
        );
        countElement.textContent = String(next);
      };

      async function postJson(url, payload, apiName) {
        const response = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });

        let result = null;
        try {
          result = await response.json();
        } catch (_error) {
          result = null;
        }

        if (!response.ok || (result && result.status === false)) {
          let message;
          if (response.status === 429 || result?.code === 429) {
            message = "Bạn đã gửi quá nhiều yêu cầu trong một khoảng thời gian ngắn. Vui lòng thử lại sau 1 phút.";
          } else {
            message =
              result?.msg ||
              result?.message ||
              result?.error ||
              `${apiName || "API"} failed with status ${response.status}`;
          }
          const error = new Error(message);
          error.api = apiName || "Unknown";
          error.result = result;
          throw error;
        }

        return result;
      }

      function resolveCollections(payload, invitation) {
        function normalizeCollection(value) {
          if (Array.isArray(value)) return value;
          if (value && typeof value === "object") {
            return Object.values(value).filter((item) => item !== undefined);
          }
          return undefined;
        }

        function deepFindCollection(source, targetKey) {
          if (!source || typeof source !== "object") return undefined;

          const visited = new Set();
          const queue = [source];

          while (queue.length > 0) {
            const current = queue.shift();
            if (!current || typeof current !== "object") continue;
            if (visited.has(current)) continue;
            visited.add(current);

            if (Array.isArray(current)) {
              current.forEach((item) => {
                if (item && typeof item === "object") queue.push(item);
              });
              continue;
            }

            if (Array.isArray(current[targetKey])) {
              return current[targetKey];
            }

            Object.keys(current).forEach((key) => {
              const nextValue = current[key];
              if (nextValue && typeof nextValue === "object") {
                queue.push(nextValue);
              }
            });
          }

          return undefined;
        }

        return {
          wishes:
            normalizeCollection(payload?.wishes) ||
            normalizeCollection(invitation?.wishes) ||
            normalizeCollection(deepFindCollection(payload, "wishes")),
          rsvps:
            normalizeCollection(payload?.rsvps) ||
            normalizeCollection(invitation?.rsvps) ||
            normalizeCollection(deepFindCollection(payload, "rsvps")),
        };
      }

      function extractArrayFromAny(source, targetKey) {
        if (!source) return undefined;

        if (Array.isArray(source)) {
          return source;
        }

        if (typeof source !== "object") {
          return undefined;
        }

        const direct = source[targetKey];
        if (Array.isArray(direct)) {
          return direct;
        }

        const levelOne = source?.data;
        if (Array.isArray(levelOne)) {
          return levelOne;
        }
        if (Array.isArray(levelOne?.[targetKey])) {
          return levelOne[targetKey];
        }
        if (Array.isArray(levelOne?.data)) {
          return levelOne.data;
        }
        if (Array.isArray(levelOne?.data?.[targetKey])) {
          return levelOne.data[targetKey];
        }

        const deepQueue = [source];
        const visited = new Set();
        while (deepQueue.length > 0) {
          const current = deepQueue.shift();
          if (!current || typeof current !== "object") continue;
          if (visited.has(current)) continue;
          visited.add(current);

          if (Array.isArray(current[targetKey])) {
            return current[targetKey];
          }

          Object.keys(current).forEach((key) => {
            const value = current[key];
            if (value && typeof value === "object") {
              deepQueue.push(value);
            }
          });
        }

        return undefined;
      }

      async function fetchCollectionBySlug(endpoint, slug, targetKey) {
        if (!slug) return undefined;

        try {
          const url = new URL(endpoint);
          url.searchParams.set("slug", slug);

          const response = await fetch(url.toString(), {
            method: "GET",
            headers: { Accept: "application/json" },
            cache: "no-store",
          });

          if (!response.ok) {
            return undefined;
          }

          const text = await response.text();
          if (!text) return undefined;

          let data;
          try {
            data = JSON.parse(text);
          } catch (_error) {
            return undefined;
          }

          return extractArrayFromAny(data, targetKey);
        } catch (_error) {
          return undefined;
        }
      }

      function resolvePasswordOptions(overrides = {}) {
        // Only use passwords explicitly passed by the caller, or that the
        // user has typed (and the lock script has stashed in sessionStorage).
        //
        // Do NOT auto-pull from window.invitation_password_*,
        // window.invitationLockStatus, or URL query params — those values
        // are embedded into the published HTML at compile time, which
        // would bypass the password requirement and leak credentials on
        // every page load.
        const slug = firstNonEmpty(
          overrides.slug,
          window.invitation_slug,
          window.invitationLockStatus && window.invitationLockStatus.slug,
        );

        let sessionWishes = "";
        let sessionRsvp = "";
        if (slug && typeof sessionStorage !== "undefined") {
          try {
            sessionWishes =
              sessionStorage.getItem("invitation_" + slug + "_wishes") || "";
            sessionRsvp =
              sessionStorage.getItem("invitation_" + slug + "_rsvp") || "";
          } catch (_e) {
            sessionWishes = "";
            sessionRsvp = "";
          }
        }

        const wishesPassword = firstNonEmpty(
          overrides.passwordWishes,
          overrides.wishesPassword,
          overrides.password_wishes,
          sessionWishes,
        );

        const rsvpPassword = firstNonEmpty(
          overrides.passwordRsvp,
          overrides.rsvpPassword,
          overrides.password_rsvp,
          sessionRsvp,
        );

        return {
          wishesPassword,
          rsvpPassword,
        };
      }

      function appendPasswordParams(url, passwords = {}) {
        if (!url || !url.searchParams) return;

        // Only send the canonical param names that the backend expects.
        // Avoid duplicating with snake_case / alternative casings.
        if (passwords.wishesPassword) {
          url.searchParams.set("passwordWishes", passwords.wishesPassword);
        }

        if (passwords.rsvpPassword) {
          url.searchParams.set("passwordRsvp", passwords.rsvpPassword);
        }
      }

      function resolveLockState(payload, invitation, collections) {
        const previous = window.invitationLockStatus || {};

        const wishesLockedRaw = firstDefined(
          payload?.wishes_locked,
          payload?.wishesLocked,
          invitation?.wishes_locked,
          invitation?.wishesLocked,
        );
        const rsvpLockedRaw = firstDefined(
          payload?.rsvps_locked,
          payload?.rsvp_locked,
          payload?.rsvpLocked,
          payload?.rsvpsLocked,
          invitation?.rsvps_locked,
          invitation?.rsvp_locked,
          invitation?.rsvpLocked,
          invitation?.rsvpsLocked,
        );

        const wishesVisibility = firstDefined(
          payload?.wishes_visibility,
          payload?.wishesVisibility,
          invitation?.wishes_visibility,
          invitation?.wishesVisibility,
        );
        const rsvpVisibility = firstDefined(
          payload?.rsvp_visibility,
          payload?.rsvpVisibility,
          payload?.rsvps_visibility,
          payload?.rsvpsVisibility,
          invitation?.rsvp_visibility,
          invitation?.rsvpVisibility,
          invitation?.rsvps_visibility,
          invitation?.rsvpsVisibility,
        );

        const isPasswordVisibility = (value) =>
          String(value || "").toLowerCase() === "password";

        const hasWishesArray = Array.isArray(collections?.wishes);
        const hasRsvpsArray = Array.isArray(collections?.rsvps);

        let wishesLocked;
        if (wishesLockedRaw !== undefined) {
          wishesLocked = normalizeLockFlag(wishesLockedRaw);
        } else if (hasWishesArray) {
          wishesLocked = false;
        } else if (wishesVisibility !== undefined) {
          wishesLocked = isPasswordVisibility(wishesVisibility);
        } else {
          wishesLocked = normalizeLockFlag(previous.wishesLocked);
        }

        let rsvpLocked;
        if (rsvpLockedRaw !== undefined) {
          rsvpLocked = normalizeLockFlag(rsvpLockedRaw);
        } else if (hasRsvpsArray) {
          rsvpLocked = false;
        } else if (rsvpVisibility !== undefined) {
          rsvpLocked = isPasswordVisibility(rsvpVisibility);
        } else {
          rsvpLocked = normalizeLockFlag(previous.rsvpLocked);
        }

        return { wishesLocked, rsvpLocked };
      }

      function applyCollectionsIfPresent(collections) {
        if (Array.isArray(collections.wishes)) {
          state.cachedWishes = collections.wishes.slice();
          window.__preloadedWishes = state.cachedWishes;
        }

        if (Array.isArray(collections.rsvps)) {
          state.cachedRsvps = collections.rsvps.slice();
          window.__preloadedRsvps = state.cachedRsvps;
        }
      }

      async function fetchInvitationWithPassword(options = {}) {
        const slug = firstNonEmpty(options.slug);
        const passwords = resolvePasswordOptions(options);

        if (!slug) {
          throw new Error("Không tìm thấy slug thiệp mời.");
        }

        syncGlobalLockStatus({
          slug,
        });

        const url = new URL(INVITATION_ENDPOINT);
        url.searchParams.set("slug", slug);
        appendPasswordParams(url, passwords);

        state.loading.fetchingInvitation = true;

        try {
          const response = await fetch(url.toString(), {
            method: "GET",
            headers: { Accept: "application/json" },
            cache: "no-store",
          });

          const rawText = await response.text();
          let responseData = {};

          if (rawText) {
            try {
              responseData = JSON.parse(rawText);
            } catch (_parseError) {
              throw new Error(
                "Dữ liệu trả về không hợp lệ từ API invitation.",
              );
            }
          }

          if (!response.ok || responseData?.status === false) {
            throw new Error(
              responseData?.msg ||
              responseData?.message ||
              `Lỗi tải dữ liệu thiệp mời (${response.status}).`,
            );
          }

          const payload = resolveApiPayload(responseData);
          const invitation =
            payload?.invitation ||
            (Array.isArray(payload) ? payload[0] : payload);

          return {
            slug,
            payload,
            invitation,
            passwordWishes: passwords.wishesPassword,
            passwordRsvp: passwords.rsvpPassword,
          };
        } catch (error) {
          console.error("fetchInvitationWithPassword failed:", error);
          throw error;
        } finally {
          state.loading.fetchingInvitation = false;
        }
      }

      window.fetchInvitationWithPassword = fetchInvitationWithPassword;

      async function checkPasswordUnlock(options = {}) {
        if (state.pendingUnlockPromise) {
          return state.pendingUnlockPromise;
        }

        state.pendingUnlockPromise = (async function runUnlockCheck() {
          const fetchResult = await fetchInvitationWithPassword(options);
          const payload = fetchResult.payload || {};
          const invitation = fetchResult.invitation || {};

          const collections = resolveCollections(payload, invitation);

          if (!Array.isArray(collections.wishes) || !Array.isArray(collections.rsvps)) {
            const fallbackSlug = firstNonEmpty(
              fetchResult.slug,
              invitation?.slug,
              payload?.slug,
              getInvitationContext().slug,
            );

            const [fallbackWishes, fallbackRsvps] = await Promise.all([
              Array.isArray(collections.wishes)
                ? Promise.resolve(undefined)
                : (async () => {
                  const url = new URL(WISH_ENDPOINT);
                  url.searchParams.set("slug", fallbackSlug);
                  appendPasswordParams(url, {
                    wishesPassword: fetchResult.passwordWishes,
                    rsvpPassword: fetchResult.passwordRsvp,
                  });
                  return fetchCollectionBySlug(url.toString(), fallbackSlug, "wishes");
                })(),
              Array.isArray(collections.rsvps)
                ? Promise.resolve(undefined)
                : (async () => {
                  const url = new URL(RSVP_ENDPOINT);
                  url.searchParams.set("slug", fallbackSlug);
                  appendPasswordParams(url, {
                    wishesPassword: fetchResult.passwordWishes,
                    rsvpPassword: fetchResult.passwordRsvp,
                  });
                  return fetchCollectionBySlug(url.toString(), fallbackSlug, "rsvps");
                })(),
            ]);

            if (!Array.isArray(collections.wishes) && Array.isArray(fallbackWishes)) {
              collections.wishes = fallbackWishes;
            }
            if (!Array.isArray(collections.rsvps) && Array.isArray(fallbackRsvps)) {
              collections.rsvps = fallbackRsvps;
            }
          }

          applyCollectionsIfPresent(collections);

          const lockState = resolveLockState(payload, invitation, collections);

          const effectiveWishesLocked =
            lockState.wishesLocked && !Array.isArray(collections.wishes);
          const effectiveRsvpLocked =
            lockState.rsvpLocked && !Array.isArray(collections.rsvps);

          syncGlobalLockStatus({
            uuid: firstNonEmpty(
              invitation?.uuid,
              payload?.uuid,
              window.invitation_uuid,
            ),
            slug: firstNonEmpty(
              fetchResult.slug,
              invitation?.slug,
              payload?.slug,
              getInvitationContext().slug,
            ),
            wishesLocked: effectiveWishesLocked,
            rsvpLocked: effectiveRsvpLocked,
            passwordWishes: fetchResult.passwordWishes,
            wishesPassword: fetchResult.passwordWishes,
            password_wishes: fetchResult.passwordWishes,
            passwordRsvp: fetchResult.passwordRsvp,
            rsvpPassword: fetchResult.passwordRsvp,
            password_rsvp: fetchResult.passwordRsvp,
          });

          toggleEyeButton(
            state.cachedRsvps.length > 0 || state.cachedWishes.length > 0,
          );
          updateRsvpCounts();
          renderWishes(state.cachedWishes);
          renderRsvpList(state.currentRsvpTab);

          return {
            wishesUnlocked: !effectiveWishesLocked,
            rsvpUnlocked: !effectiveRsvpLocked,
            wishesLocked: effectiveWishesLocked,
            rsvpLocked: effectiveRsvpLocked,
            payload,
          };
        })();

        try {
          return await state.pendingUnlockPromise;
        } finally {
          state.pendingUnlockPromise = null;
        }
      }

      window.checkPasswordUnlock = checkPasswordUnlock;

      async function refreshInvitationState(overrides = {}) {
        const passwords = resolvePasswordOptions(overrides);

        return checkPasswordUnlock({
          slug: firstNonEmpty(
            overrides.slug,
            getInvitationContext().slug,
            resolvePageSlug(),
          ),
          passwordWishes: passwords.wishesPassword,
          passwordRsvp: passwords.rsvpPassword,
        });
      }

      window.refreshInvitationState = refreshInvitationState;

      async function ensureInvitationUuid(context) {
        if (context.uuid) {
          return context.uuid;
        }

        if (!context.slug) {
          return "";
        }

        try {
          const result = await fetchInvitationWithPassword({
            slug: context.slug,
          });

          const uuid = firstNonEmpty(
            result?.invitation?.uuid,
            result?.payload?.uuid,
          );
          if (uuid) {
            syncGlobalLockStatus({ uuid, slug: context.slug });
            return uuid;
          }
        } catch (error) {
          console.error("Không thể resolve invitation_uuid từ slug:", error);
        }

        return "";
      }

      async function handleWishesSubmit(event) {
        if (event) {
          if (typeof event.preventDefault === "function")
            event.preventDefault();
          if (typeof event.stopPropagation === "function")
            event.stopPropagation();
          if (typeof event.stopImmediatePropagation === "function") {
            event.stopImmediatePropagation();
          }
        }

        const form =
          event?.target?.tagName === "FORM" ? event.target : getWishesForm();
        if (!form) return false;

        if (state.loading.submittingWish) {
          return false;
        }

        if (
          typeof form.checkValidity === "function" &&
          !form.checkValidity()
        ) {
          if (typeof form.reportValidity === "function") {
            form.reportValidity();
          }
          notify("Vui lòng nhập đầy đủ thông tin bắt buộc!");
          return false;
        }

        const formData = new FormData(form);
        const guestName = firstNonEmpty(
          formData.get("wishName"),
          formData.get("name"),
          formData.get("guest_name"),
        );
        const message = firstNonEmpty(
          formData.get("wishMessage"),
          formData.get("message"),
          formData.get("content"),
        );

        if (!guestName || !message) {
          notify("Vui lòng nhập tên và lời chúc!");
          return false;
        }

        const submitBtn =
          document.getElementById("btn_submit_wish") ||
          form.querySelector('button[type="submit"], button');

        state.loading.submittingWish = true;
        setButtonLoading(submitBtn, true, "Đang gửi...");

        try {
          // Lấy context và đảm bảo có UUID
          const context = getInvitationContext();
          console.log('[handleWishesSubmit] Initial context:', context);

          // Nếu chưa có UUID, gọi API để lấy
          let uuid = context.uuid || getInvitationUuid();
          console.log('[handleWishesSubmit] UUID before ensure:', uuid);

          if (!uuid && context.slug) {
            console.log('[handleWishesSubmit] Calling ensureInvitationUuid...');
            uuid = await ensureInvitationUuid(context);
            console.log('[handleWishesSubmit] UUID after ensure:', uuid);
          }

          const payload = attachInvitationRef(
            {
              guest_name: guestName,
              message,
            },
            { slug: context.slug, uuid },
          );

          await postJson(WISH_ENDPOINT, payload, "Wishes");
          notify("Cảm ơn lời chúc của bạn!");
          form.reset();

          const refreshSlug = resolvePageSlug();
          if (refreshSlug) {
            await refreshInvitationState({ slug: refreshSlug });
          }
        } catch (error) {
          console.error("Wishes submit error:", error);
          notify(error.message || "Gửi lời chúc thất bại, vui lòng thử lại!");
        } finally {
          state.loading.submittingWish = false;
          setButtonLoading(submitBtn, false, "");
        }

        return false;
      }

      window.handleWishesSubmit = handleWishesSubmit;
      window.handleWishSubmit = handleWishesSubmit;

      async function handleRsvpSubmit(event) {
        if (event) {
          if (typeof event.preventDefault === "function")
            event.preventDefault();
          if (typeof event.stopPropagation === "function")
            event.stopPropagation();
          if (typeof event.stopImmediatePropagation === "function") {
            event.stopImmediatePropagation();
          }
        }

        const form =
          event?.target?.tagName === "FORM" ? event.target : getRsvpForm();
        if (!form) return false;

        if (state.loading.submittingRsvp) {
          return false;
        }

        if (
          typeof form.checkValidity === "function" &&
          !form.checkValidity()
        ) {
          if (typeof form.reportValidity === "function") {
            form.reportValidity();
          }
          notify("Vui lòng nhập đầy đủ thông tin bắt buộc!");
          return false;
        }

        const formData = new FormData(form);
        const guestName = firstNonEmpty(
          formData.get("name"),
          formData.get("guest_name"),
        );

        if (!guestName) {
          notify("Vui lòng nhập tên!");
          return false;
        }

        const guests = resolveGuests(form, formData);

        if (guests < 1) {
          notify("Số người tham dự không hợp lệ!");
          return false;
        }

        const message = firstNonEmpty(
          formData.get("message"),
          formData.get("note"),
        );
        const events = collectEvents(form, formData);

        const submitBtn =
          document.getElementById("btn_submit_rsvp") ||
          form.querySelector('button[type="submit"], button');

        state.loading.submittingRsvp = true;
        setButtonLoading(submitBtn, true, "Đang gửi...");

        try {
          // Lấy context và đảm bảo có UUID
          const context = getInvitationContext();
          console.log('[handleRsvpSubmit] Initial context:', context);

          // Nếu chưa có UUID, gọi API để lấy
          let uuid = context.uuid || getInvitationUuid();
          console.log('[handleRsvpSubmit] UUID before ensure:', uuid);

          if (!uuid && context.slug) {
            console.log('[handleRsvpSubmit] Calling ensureInvitationUuid...');
            uuid = await ensureInvitationUuid(context);
            console.log('[handleRsvpSubmit] UUID after ensure:', uuid);
          }

          const rsvpPayload = attachInvitationRef(
            {
              guest_name: guestName,
              phone: firstNonEmpty(formData.get("phone")),
              number_of_guests: guests,
              message: message || null,
              status: resolveStatus(form, formData),
              event_types: events.length > 0 ? events : [""],
            },
            {
              slug: context.slug,
              uuid,
            },
          );

          const mergedForm = shouldSubmitBoth(form);
          const shouldSubmitWish = mergedForm && !!message;

          if (shouldSubmitWish) {
            const wishPayload = attachInvitationRef(
              {
                guest_name: guestName,
                message,
              },
              { slug: context.slug, uuid },
            );

            const results = await Promise.allSettled([
              postJson(RSVP_ENDPOINT, rsvpPayload, "RSVP"),
              postJson(WISH_ENDPOINT, wishPayload, "Wishes"),
            ]);

            const rsvpSuccess = results[0]?.status === "fulfilled";
            const wishSuccess = results[1]?.status === "fulfilled";

            const failures = results
              .filter((item) => item.status === "rejected")
              .map((item) => item.reason || {});

            failures.forEach((error) => {
              console.error(
                "[Unified RSVP/Wish submit] API failed:",
                error.api || "Unknown",
                error,
              );
            });

            if (rsvpSuccess && wishSuccess) {
              notify("Cảm ơn bạn đã xác nhận tham dự và gửi lời chúc!");
              resetRsvpForm(form);
            } else if (rsvpSuccess && !wishSuccess) {
              var wishErrMsg = failures.find(function (f) { return f.api === "Wishes"; })?.message;
              notify(wishErrMsg || "RSVP đã ghi nhận nhưng gửi lời chúc thất bại.");
              resetRsvpForm(form);
            } else if (!rsvpSuccess && wishSuccess) {
              var rsvpErrMsg = failures.find(function (f) { return f.api === "RSVP"; })?.message;
              notify(rsvpErrMsg || "Gửi lời chúc thành công nhưng RSVP thất bại, vui lòng thử lại RSVP.");
            } else {
              var bothMsgs = failures.map(function (f) { return f.message; }).filter(Boolean).join("\n");
              notify(bothMsgs || "Gửi xác nhận tham dự và lời chúc thất bại, vui lòng thử lại!");
            }

            const refreshSlug = resolvePageSlug();
            if (refreshSlug) {
              await refreshInvitationState({ slug: refreshSlug });
            }

            return false;
          }

          await postJson(RSVP_ENDPOINT, rsvpPayload, "RSVP");
          notify("Cảm ơn bạn đã xác nhận tham dự!");
          resetRsvpForm(form);

          const refreshSlug = resolvePageSlug();
          if (refreshSlug) {
            await refreshInvitationState({ slug: refreshSlug });
          }
        } catch (error) {
          console.error("RSVP submit error:", error);
          notify(
            error.message ||
            "Gửi xác nhận tham dự thất bại, vui lòng thử lại!",
          );
        } finally {
          state.loading.submittingRsvp = false;
          setButtonLoading(submitBtn, false, "");
        }

        return false;
      }

      window.handleRsvpSubmit = handleRsvpSubmit;
      window.handleSubmit = handleRsvpSubmit;

      function bindFormSubmit(form, handler, markerKey) {
        if (!form || form.dataset[markerKey] === "1") return;

        form.dataset[markerKey] = "1";
        // Remove inline onsubmit so only the JS-bound listener fires.
        // The template HTML keeps the inline as a fallback for SSR/no-JS
        // environments, but once we've bound a listener we own the submit
        // and the inline would just cause a duplicate POST + duplicate
        // refetch on every wish/rsvp submission.
        if (form.hasAttribute("onsubmit")) {
          form.removeAttribute("onsubmit");
        }
        form.addEventListener(
          "submit",
          function (event) {
            if (event.__nhathieponlineHandled) return;
            event.__nhathieponlineHandled = true;
            handler(event);
          },
          true,
        );
      }

      function bindSubmitHandlers() {
        const rsvpForm = getRsvpForm();
        const wishesForm = getWishesForm();

        bindFormSubmit(rsvpForm, handleRsvpSubmit, "nhathieponlineRsvpSubmitBound");

        if (wishesForm && wishesForm !== rsvpForm) {
          bindFormSubmit(
            wishesForm,
            handleWishesSubmit,
            "nhathieponlineWishesSubmitBound",
          );
        }
      }

      window.fetchInvitationData = function () {
        return refreshInvitationState();
      };

      window.fetchAndRenderWishes = fetchAndRenderWishes;
      window.updateRsvpCounts = updateRsvpCounts;
      window.renderWishes = renderWishes;

      function initializeRuntime() {
        syncGlobalLockStatus(window.invitationLockStatus || {});

        // Clear UUID sai từ cache (UUID không có dấu gạch ngang)
        if (window.invitation_uuid && !window.invitation_uuid.includes('-')) {
          console.warn('[initializeRuntime] Clearing invalid UUID from cache:', window.invitation_uuid);
          delete window.invitation_uuid;
          if (typeof sessionStorage !== 'undefined') {
            try {
              sessionStorage.removeItem('invitation_uuid');
            } catch (_e) { }
          }
        }

        const modal = document.getElementById("rsvpModal");
        if (modal && modal.dataset.nhathieponlineCloseBound !== "1") {
          modal.dataset.nhathieponlineCloseBound = "1";
          modal.addEventListener("click", function (event) {
            if (event.target === modal) {
              window.closeRsvpModal();
            }
          });
        }

        ensureSubmitButtonIds();
        bindSubmitHandlers();

        const toggleRsvpInlineBtn = document.getElementById(
          "toggleRsvpListInline",
        );
        const rsvpInlineContainer = document.getElementById(
          "rsvpInlineContainer",
        );
        if (
          toggleRsvpInlineBtn &&
          rsvpInlineContainer &&
          toggleRsvpInlineBtn.dataset.nhathieponlineToggleBound !== "1"
        ) {
          toggleRsvpInlineBtn.dataset.nhathieponlineToggleBound = "1";
          toggleRsvpInlineBtn.addEventListener("click", function () {
            const isHidden =
              rsvpInlineContainer.style.display === "none" ||
              rsvpInlineContainer.style.display === "";
            rsvpInlineContainer.style.display = isHidden ? "block" : "none";
            const label = toggleRsvpInlineBtn.querySelector("span");
            if (label) {
              label.textContent = isHidden
                ? "Ẩn danh sách xác nhận"
                : "Xem danh sách xác nhận";
            }
          });
        }
        toggleEyeButton(
          state.cachedRsvps.length > 0 || state.cachedWishes.length > 0,
        );
        updateRsvpCounts();
        renderWishes(state.cachedWishes);
        renderRsvpList(state.currentRsvpTab);

        // Requirement: always re-check lock state on page load.
        const initialSlug = resolvePageSlug();
        if (initialSlug) {
          syncGlobalLockStatus({ slug: initialSlug });
        }
        refreshInvitationState({ slug: initialSlug }).catch((error) => {
          console.error("Initial lock check failed:", error);
        });
      }

      function mountStandardRefactoredRuntime() {
        if (
          typeof window === "undefined" ||
          typeof document === "undefined"
        ) {
          return;
        }

        if (window[RUNTIME_KEY]) {
          return;
        }

        window[RUNTIME_KEY] = true;
        initializeRuntime();
      }

      // SSR integration hint:
      // React/Next.js: useEffect(() => window.mountStandardRefactoredRuntime?.(), []);
      // Vue/Nuxt/Astro: onMounted(() => window.mountStandardRefactoredRuntime?.());
      window.mountStandardRefactoredRuntime = mountStandardRefactoredRuntime;

      if (typeof window !== "undefined" && typeof document !== "undefined") {
        if (document.readyState === "loading") {
          document.addEventListener(
            "DOMContentLoaded",
            mountStandardRefactoredRuntime,
            { once: true },
          );
        } else {
          mountStandardRefactoredRuntime();
        }
      }
    })();
