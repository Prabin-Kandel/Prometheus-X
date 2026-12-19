(() => {
  const login = document.querySelector("#admin-login");

  const otp = document.querySelector("#admin-otp");

  const emailKey = "px_admin_email_pending";

  const error = (message) => {
    const element = document.querySelector("#form-error");

    if (element) element.textContent = message || "";
  };

  const status = (message) => {
    const element = document.querySelector("#auth-status");

    if (element) element.textContent = message || "";
  };

  const busy = (value) => {
    document
      .querySelectorAll('button[type="submit"], button[data-auth-action]')

      .forEach((button) => {
        button.disabled = value;
      });
  };

  const getPendingEmail = () =>
    sessionStorage.getItem(emailKey)?.trim().toLowerCase() || "";

  if (otp && !getPendingEmail()) {
    location.replace("login.html");

    return;
  }

  login?.addEventListener("submit", async (event) => {
    event.preventDefault();

    error("");

    status("");

    const email = document.querySelector("#email")?.value.trim().toLowerCase();

    const password = document.querySelector("#password")?.value || "";

    if (!/^\S+@\S+\.\S+$/.test(email) || !password) {
      error("Enter the administrator email and password.");

      return;
    }

    busy(true);

    status("Checking administrator credentials…");

    try {
      await PX_AUTH.signInAdminPassword(email, password);

      const access = await PX_AUTH.requireRole("admin");

      if (!access) {
        await PX_AUTH.signOut();

        throw new Error(
          "Access denied. This account is not an active administrator.",
        );
      }

      status("Password verified. Sending the 8-digit verification code…");

      await PX_AUTH.sendAdminOtp(email);

      sessionStorage.setItem(emailKey, email);

      status("8-digit verification code sent to the administrator email.");

      location.replace("otp.html");
    } catch (err) {
      await PX_AUTH.signOut().catch(() => {});

      error(err.message || "Administrator authentication failed.");

      status("");

      busy(false);
    }
  });

  otp?.addEventListener("submit", async (event) => {
    event.preventDefault();

    error("");

    status("");

    const email = getPendingEmail();

    const code = document
      .querySelector("#otp-code")
      ?.value.replace(/\D/g, "")
      .trim();

    if (!email) {
      location.replace("login.html");

      return;
    }

    if (!/^\d{8}$/.test(code)) {
      error("Enter the 8-digit verification code.");

      return;
    }

    busy(true);

    status("Verifying administrator code…");

    try {
      await PX_AUTH.verifyAdminOtp(email, code);

      sessionStorage.removeItem(emailKey);

      location.replace("dashboard.html");
    } catch (err) {
      error(err.message || "Invalid or expired verification code.");

      status("");

      busy(false);
    }
  });

  // FIXED: Resend a new OTP without leaving the OTP page

  document
    .querySelector("[data-resend-otp]")
    ?.addEventListener("click", async (event) => {
      event.preventDefault();

      const email = getPendingEmail();

      if (!email) {
        location.replace("login.html");

        return;
      }

      error("");

      status("Sending a new verification code…");

      busy(true);

      try {
        await PX_AUTH.sendAdminOtp(email);

        status("A new 8-digit verification code has been sent to your email.");
      } catch (err) {
        error(err.message || "Could not resend the verification code.");

        status("");
      } finally {
        busy(false);
      }
    });

  document
    .querySelector("[data-change-email]")
    ?.addEventListener("click", async (event) => {
      event.preventDefault();

      await PX_AUTH.signOut().catch(() => {});

      sessionStorage.removeItem(emailKey);

      location.replace("login.html");
    });
})();
