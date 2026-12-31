import './fonts.css'

const observer = new IntersectionObserver((entries) => {
  for (const entry of entries) {
    if (!entry.isIntersecting) continue
    const target = entry.target as HTMLElement
    setTimeout(() => target.classList.add('visible'), Number(target.dataset.delay) * 100)
    observer.unobserve(target)
  }
}, { threshold: 0.1 })

document.querySelectorAll<HTMLElement>('.fade-in').forEach((el, i) => {
  el.dataset.delay = String(i % 4)
  observer.observe(el)
})

document.querySelectorAll<HTMLButtonElement>('.faq-q').forEach((button) => {
  button.addEventListener('click', () => {
    const open = button.parentElement!.classList.toggle('open')
    button.setAttribute('aria-expanded', String(open))
  })
})
