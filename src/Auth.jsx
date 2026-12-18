import React, { useEffect, useRef, useState } from 'react'
import { Eye, EyeOff, Mail, LogOut } from 'lucide-react'
import { supabase, googleEnabled } from './data'

const forms = {
  login: ['Sign in', 'Save your transcripts across devices.', 'Sign in'],
  signup: ['Create account', 'Save and edit your transcripts across devices.', 'Create account'],
  link: [
    'Email sign-in link',
    'Get a one-time link to sign in without a password.',
    'Email me a sign-in link',
  ],
  forgot: [
    'Forgot password?',
    'Enter your account email to get a password reset link.',
    'Send reset link',
  ],
  reset: ['Set a new password', 'Choose a password for your Studio account.', 'Update password'],
}

const minimumPasswordLength = 8

export function Login({ recovery = false, close }) {
  const [mode, setMode] = useState(recovery ? 'reset' : 'login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [google, setGoogle] = useState(null)
  const [heading, description, submit] = forms[mode]
  const credentials = mode === 'login' || mode === 'signup'
  const newPassword = mode === 'signup' || mode === 'reset'

  useEffect(() => {
    if (!credentials || !supabase) return
    const check = () => googleEnabled().then(setGoogle)
    check()
    window.addEventListener('focus', check)
    return () => window.removeEventListener('focus', check)
  }, [credentials])

  function switchTo(next) {
    setMode(next)
    setMessage('')
    setPassword('')
    setShow(false)
    setError('')
  }
  async function authenticate(method) {
    if (busy) return
    setBusy(true)
    setMessage('')
    setError('')
    const redirectTo = location.origin + '/'
    const address = email.trim()
    try {
      const auth = supabase.auth
      let result
      switch (method) {
        case 'google':
          result = await auth.signInWithOAuth({ provider: 'google', options: { redirectTo } })
          break
        case 'login':
          result = await auth.signInWithPassword({ email: address, password })
          break
        case 'signup':
          result = await auth.signUp({
            email: address,
            password,
            options: { emailRedirectTo: redirectTo },
          })
          break
        case 'forgot':
          result = await auth.resetPasswordForEmail(address, { redirectTo })
          break
        case 'reset':
          result = await auth.updateUser({ password })
          break
        case 'link':
          result = await auth.signInWithOtp({
            email: address,
            options: { emailRedirectTo: redirectTo },
          })
          break
      }
      if (result.error) throw result.error
      if (method === 'reset') return close()
      if (method === 'signup' && !result.data.session) {
        setPassword('')
        setMessage(
          'Check your email to confirm your account. If you already have an account, sign in or reset your password.',
        )
      }
      if (method === 'link')
        setMessage(
          'Check your inbox for a sign-in link. Open it on this computer while Studio is running.',
        )
      if (method === 'forgot')
        setMessage('If this email belongs to an account, a password reset link is on its way.')
    } catch (err) {
      setError(err.message || 'Unable to connect. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="login">
      <form
        onSubmit={(e) => {
          e.preventDefault()
          authenticate(mode)
        }}
      >
        <img className="brand" src="/assets/studio.svg" alt="YouTube Transcript Studio" />
        <h1>{heading}</h1>
        <p>{description}</p>
        {supabase ? (
          <>
            {credentials && (
              <>
                <button
                  type="button"
                  className="outline"
                  disabled={busy || !google}
                  onClick={() => authenticate('google')}
                >
                  <svg aria-hidden="true" height="18" viewBox="0 0 24 24" width="18">
                    <path
                      d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                      fill="#4285F4"
                    ></path>
                    <path
                      d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                      fill="#34A853"
                    ></path>
                    <path
                      d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                      fill="#FBBC05"
                    ></path>
                    <path
                      d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                      fill="#EA4335"
                    ></path>
                  </svg>{' '}
                  Continue with Google
                </button>
                {google === false && <small>Google sign-in is currently unavailable.</small>}
                <div className="divider">or</div>
              </>
            )}
            {mode !== 'reset' && (
              <label>
                Email address
                <input
                  name="email"
                  type="email"
                  autoComplete="email"
                  required
                  placeholder="you@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </label>
            )}
            {(credentials || mode === 'reset') && (
              <div>
                <div className="between">
                  <label htmlFor="studio-password">
                    {mode === 'reset' ? 'New password' : 'Password'}
                  </label>
                  {mode === 'login' && (
                    <button
                      type="button"
                      className="link"
                      disabled={busy}
                      onClick={() => switchTo('forgot')}
                    >
                      Forgot password?
                    </button>
                  )}
                </div>
                <div className="password-field">
                  <input
                    id="studio-password"
                    name="password"
                    type={show ? 'text' : 'password'}
                    required
                    autoComplete={newPassword ? 'new-password' : 'current-password'}
                    minLength={newPassword ? minimumPasswordLength : 1}
                    placeholder={newPassword ? 'At least 8 characters' : 'Enter your password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                  <button
                    type="button"
                    className="icon"
                    aria-label={show ? 'Hide password' : 'Show password'}
                    onClick={() => setShow(!show)}
                  >
                    {show ? <EyeOff /> : <Eye />}
                  </button>
                </div>
              </div>
            )}
            {error && (
              <div role="alert" className="auth-error">
                {error}
              </div>
            )}
            {message && (
              <div role="status" className="auth-message">
                {message}
              </div>
            )}
            <button className="primary" disabled={busy}>
              {busy ? 'Please wait…' : submit}
            </button>
            {mode === 'login' && (
              <>
                <button
                  type="button"
                  className="outline"
                  disabled={busy}
                  onClick={() => switchTo('link')}
                >
                  <Mail />
                  Email me a sign-in link
                </button>
                <div>
                  New to Studio?{' '}
                  <button
                    type="button"
                    className="link"
                    disabled={busy}
                    onClick={() => switchTo('signup')}
                  >
                    Create account
                  </button>
                </div>
              </>
            )}
            {!recovery && mode !== 'login' && (
              <button
                type="button"
                className="link"
                disabled={busy}
                onClick={() => switchTo('login')}
              >
                Back to sign in
              </button>
            )}
          </>
        ) : (
          <p>Cloud sign-in is unavailable.</p>
        )}
        <button type="button" className="guest-link" disabled={busy} onClick={close}>
          {recovery ? 'Cancel' : 'Continue as guest'}
        </button>
      </form>
    </main>
  )
}

export function ChangePasswordDialog({ cancel, complete }) {
  const dialog = useRef(null)
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [code, setCode] = useState('')
  const [verificationRequired, setVerificationRequired] = useState(false)
  const [codeSent, setCodeSent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    dialog.current.showModal()
  }, [])

  async function sendCode() {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const { error } = await supabase.auth.reauthenticate()
      if (error) throw error
      setCode('')
      setCodeSent(true)
    } catch (err) {
      setError(err.message || 'Could not send a verification code. Try again.')
    } finally {
      setBusy(false)
    }
  }

  async function submit(event) {
    event.preventDefault()
    if (busy) return
    if (password !== confirmation) {
      setError('The new passwords must match.')
      return
    }
    setBusy(true)
    setError('')
    try {
      const { error } = await supabase.auth.updateUser({
        password,
        ...(codeSent && { nonce: code.trim() }),
      })
      if (error?.code === 'reauthentication_needed' && !codeSent) {
        setVerificationRequired(true)
        return
      }
      if (error) throw error
      complete()
    } catch (err) {
      setError(err.message || 'Could not change your password. Try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby="change-password-title"
      aria-describedby="change-password-help"
      onCancel={(event) => {
        event.preventDefault()
        if (!busy) cancel()
      }}
    >
      <h2 id="change-password-title">Change password</h2>
      <p id="change-password-help">Use at least {minimumPasswordLength} characters.</p>
      <form className="change-password-form" onSubmit={submit}>
        <label>
          New password
          <input type="password" name="new-password" autoComplete="new-password" required
            minLength={minimumPasswordLength} value={password} disabled={busy}
            onChange={(event) => setPassword(event.target.value)} />
        </label>
        <label>
          Confirm new password
          <input type="password" name="confirm-password" autoComplete="new-password" required
            minLength={minimumPasswordLength} value={confirmation} disabled={busy}
            onChange={(event) => setConfirmation(event.target.value)} />
        </label>
        {verificationRequired && (
          <div>
            <p role="status">{codeSent ? 'Check your inbox for the verification code.' : 'Verify your account to continue.'}</p>
            <button type="button" className="outline" disabled={busy} onClick={sendCode}>
              {codeSent ? 'Resend verification code' : 'Send verification code'}
            </button>
          </div>
        )}
        {codeSent && (
          <label>
            Verification code
            <input name="verification-code" autoComplete="one-time-code" required
              value={code} disabled={busy} onChange={(event) => setCode(event.target.value)} />
          </label>
        )}
        {error && <div className="auth-error" role="alert">{error}</div>}
        <div className="actions">
          <button type="button" className="outline" disabled={busy} onClick={cancel}>Cancel</button>
          <button type="submit" className="primary" disabled={busy || (verificationRequired && !codeSent)}>
            {busy ? 'Working…' : 'Update password'}
          </button>
        </div>
      </form>
    </dialog>
  )
}

export function SignOutDialog({ dirty, cancel }) {
  const dialog = useRef(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    dialog.current.showModal()
  }, [])
  async function signOut() {
    if (busy) return
    setBusy(true)
    try {
      const { error } = await supabase.auth.signOut({ scope: 'local' })
      if (error) throw error
    } catch (err) {
      setError(err.message || 'Could not sign out. Try again.')
      setBusy(false)
    }
  }
  return (
    <dialog
      ref={dialog}
      aria-labelledby="sign-out-title"
      aria-describedby="sign-out-description"
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) cancel()
      }}
    >
      <h2 id="sign-out-title">Sign out of Studio?</h2>
      <p id="sign-out-description">
        {dirty
          ? 'You’ll lose unsaved edits if you sign out now.'
          : 'You’ll need to sign in again to access your saved transcripts on this device.'}
      </p>
      {error && (
        <div className="auth-error" role="alert">
          {error}
        </div>
      )}
      <div className="actions">
        <button className="outline" disabled={busy} onClick={cancel}>
          Cancel
        </button>
        <button className="primary" disabled={busy} onClick={signOut}>
          <LogOut />
          {busy ? 'Signing out…' : 'Sign out'}
        </button>
      </div>
    </dialog>
  )
}
