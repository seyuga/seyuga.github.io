Name:           linva
Version:        0.2.0
Release:        1%{?dist}
Summary:        Lightweight text editor for Linux
License:        LicenseRef-Unspecified
URL:            https://seyuga.ru/linva/
Source0:        %{name}-%{version}.tar.gz
BuildRequires:  cargo
BuildRequires:  pkgconfig(gtk4) >= 4.10
Requires:       gtk4 >= 4.10

%description
A text editor for notes, settings and logs.

%prep
%autosetup

%build
cargo build --release --locked --offline

%install
target="${CARGO_TARGET_DIR:-target}"
install -Dm755 "$target/release/linva" %{buildroot}%{_bindir}/linva
install -Dm644 packaging/io.github.seyuga.linva.desktop %{buildroot}%{_datadir}/applications/io.github.seyuga.linva.desktop
for icon in packaging/icons/hicolor/*/apps/io.github.seyuga.linva.png; do
    install -Dm644 "$icon" "%{buildroot}%{_datadir}/${icon#packaging/}"
done

%files
%{_bindir}/linva
%{_datadir}/applications/io.github.seyuga.linva.desktop
%{_datadir}/icons/hicolor/*/apps/io.github.seyuga.linva.png
